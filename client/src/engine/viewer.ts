// Ağaç görüntüleyici: sahneyi kurar, varlıkları yükler, kamerayı ve etkileşimi yönetir.
// React tarafı yalnızca bu sınıfın genel API'sini kullanır.
import { CHARACTER, catalogItem, sceneById, type SceneItem } from '../../../shared/catalog.ts';
import type { Transform } from '../../../shared/schemas.ts';
import { AssetLibrary, type ModelAsset } from './assets.ts';
import { detectQuality } from './caps.ts';
import { limitAt, OrbitControls, type CameraLimitMap } from './controls.ts';
import cameraLimits from '../../../shared/camera-limits.json' with { type: 'json' };
import { fromTRS, hexToLinear, invert, mat4, multiply, quatFromEuler, raySphere, rayTriangle, transformPoint, v3, type Mat4, type Ray, type Vec3 } from './math.ts';
import { makeCamera, Renderer, type Camera, type QualityLevel } from './renderer.ts';
import { createEntity, rigFromScene, type Entity, type ParticleKind, type PointLight, type World } from './world.ts';

export type ItemKind = 'ornament' | 'gift' | 'skirt' | 'lights' | 'garland';

export interface ViewerItem {
  uid: string;
  catalogId: string;
  kind: ItemKind;
  transform: Transform;
  visible?: boolean;
  label?: string;
  source: 'layout' | 'message';
}

export interface ViewerState {
  modelId: string;
  sceneId: string;
  topperId: string;
  items: ViewerItem[];
  characterStage: number | null;
  focus?: 'tree' | 'character';
}

export interface ViewerOptions {
  canvas: HTMLCanvasElement;
  assetsBaseUrl: string;
  quality?: QualityLevel | 'auto';
  intro?: boolean;
  autoRotate?: boolean;
  onProgress?(p: number): void;
  onHover?(item: ViewerItem | null, x: number, y: number): void;
  onTap?(item: ViewerItem | null): void;
  onSelect?(uid: string | null): void;
  onPlace?(transform: Transform): void;
  onDragEnd?(uid: string, transform: Transform): void;
  onWheelHint?(): void;
  onQualityChange?(q: QualityLevel): void;
  onContextLost?(lost: boolean): void;
}

const FOV = (38 * Math.PI) / 180;
const LIMITS = cameraLimits as Record<string, CameraLimitMap>;
/** Dikey (telefon) ekranda kamerayı geri çekmek yerine görüş açısını genişletir; böylece kamera kulübe
 *  duvarlarından, evlerden ya da tepelerden geçmeden ağacın tamamı görünür. Yatay ekranda 38° sabit kalır. */
export function fovFor(aspect: number): number {
  if (aspect >= 0.8) return FOV;
  return Math.min((68 * Math.PI) / 180, 2 * Math.atan((Math.tan(FOV / 2) * 0.8) / Math.max(aspect, 0.3)));
}
const PIRIL_POS: Vec3 = [1.55, 0, 0.62];
const ORNAMENT_DISPLAY_SCALE = 1.45;
/** Ziyaretçilerin mektup süsleri ağacın asıl hikâyesi: sahibin kendi süslerinden biraz büyük ve hafifçe
 *  parlayarak görünür, böylece telefon ekranında ışıkların ve simlerin arasında kaybolmaz. */
const MESSAGE_ORNAMENT_BOOST = 1.6;

export { webgl2Supported, detectQuality } from './caps.ts';

export function transformMatrix(t: Transform, kind: ItemKind = 'gift', boost = 1): Mat4 {
  const s = t.scale * (kind === 'ornament' ? ORNAMENT_DISPLAY_SCALE * boost : 1);
  return fromTRS(mat4(), [t.position.x, t.position.y, t.position.z], quatFromEuler(t.rotation.x, t.rotation.y, t.rotation.z), [s, s, s]);
}

const round = (n: number) => Math.round(n * 1000) / 1000;
const IDENTITY: Transform = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: 1 };

export class TreeViewer {
  readonly gl: WebGL2RenderingContext;
  readonly renderer: Renderer;
  readonly assets: AssetLibrary;
  private controls: OrbitControls;
  private world: World;
  private state: ViewerState | null = null;
  private sceneAsset: ModelAsset | null = null;
  private limitMap: CameraLimitMap | null = null;
  private treeAsset: ModelAsset | null = null;
  private itemEntities = new Map<string, Entity>();
  private character: Entity | null = null;
  private ghost: Entity | null = null;
  private ghostKind: ItemKind | null = null;
  private selected: string | null = null;
  private dragging: { uid: string; pointerId: number; kind: ItemKind } | null = null;
  private mode: 'view' | 'edit' = 'view';
  private raf = 0;
  private start = performance.now();
  private last = performance.now();
  private visible = true;
  private destroyed = false;
  private lost = false;
  private qualityLevel: QualityLevel;
  private autoQuality: boolean;
  private frameTimes: number[] = [];
  private observers: Array<{ disconnect(): void }> = [];
  private camera: Camera;
  private loadToken = 0;
  private hoverAt: { x: number; y: number } | null = null;
  private hoverItem: string | null = null;
  private blinkAt = 0;
  private extraLights: PointLight[] = [];
  private onVisibility = () => { this.visible = document.visibilityState === 'visible'; if (this.visible) this.loop(); };

  static async create(opts: ViewerOptions): Promise<TreeViewer> {
    const gl = opts.canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WEBGL2_UNAVAILABLE');
    return new TreeViewer(gl, opts);
  }

  private opts: ViewerOptions;
  private constructor(gl: WebGL2RenderingContext, opts: ViewerOptions) {
    this.gl = gl;
    this.opts = opts;
    this.autoQuality = !opts.quality || opts.quality === 'auto';
    this.qualityLevel = this.autoQuality ? detectQuality() : (opts.quality as QualityLevel);
    this.renderer = new Renderer(gl, this.qualityLevel);
    if (!this.renderer.hdr && this.qualityLevel === 'high') this.renderer.setQuality((this.qualityLevel = 'medium'));
    this.assets = new AssetLibrary(gl, opts.assetsBaseUrl);
    this.assets.onProgress = (l, t) => opts.onProgress?.(t ? Math.min(1, l / t) : 1);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.controls = new OrbitControls(opts.canvas, {
      tap: (x, y) => this.handleTap(x, y),
      hover: (x, y) => { this.hoverAt = { x, y }; },
      leave: () => { this.hoverAt = null; if (this.hoverItem) { this.hoverItem = null; opts.onHover?.(null, 0, 0); } },
      wheelHint: () => opts.onWheelHint?.(),
      interact: () => {},
    }, reduced);
    this.controls.autoRotate = opts.autoRotate !== false;
    this.controls.claim = (e) => this.claimPointer(e);
    this.world = { entities: [], rig: rigFromScene(null, sceneById('aurora')!.theme), env: null, particles: [], particleColors: [[1, 1, 1], [1, 1, 1], [1, 1, 1]], version: 0 };
    this.camera = makeCamera([0, 1.5, 5], [0, 1.15, 0], FOV, 1);
    const canvas = opts.canvas;
    canvas.addEventListener('webglcontextlost', this.onLost, false);
    canvas.addEventListener('webglcontextrestored', this.onRestored, false);
    canvas.addEventListener('pointerdown', this.onDragDown);
    canvas.addEventListener('pointermove', this.onDragMove);
    canvas.addEventListener('pointerup', this.onDragUp);
    canvas.addEventListener('pointercancel', this.onDragUp);
    document.addEventListener('visibilitychange', this.onVisibility);
    if ('ResizeObserver' in window) {
      const ro = new ResizeObserver(() => this.resize());
      ro.observe(canvas);
      this.observers.push(ro);
    }
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((entries) => { const v = entries.some((e) => e.isIntersecting); if (v && !this.visible) { this.visible = true; this.loop(); } else this.visible = v; });
      io.observe(canvas);
      this.observers.push(io);
    }
    this.resize();
    this.loop();
  }

  // ── Durum ─────────────────────────────────────────────────────────
  async setState(next: ViewerState) {
    const token = ++this.loadToken;
    const prev = this.state;
    this.state = next;
    const scene = sceneById(next.sceneId) ?? sceneById('aurora')!;
    const ids = new Set<string>([scene.id, next.modelId, next.topperId, ...next.items.filter((i) => i.visible !== false).map((i) => i.catalogId)]);
    if (next.characterStage !== null) ids.add('piril');
    const [loaded, env] = await Promise.all([Promise.all([...ids].map((id) => this.assets.load(id).catch(() => null))), this.assets.env(scene.id).catch(() => null)]);
    if (token !== this.loadToken || this.destroyed) return;
    const byId = new Map<string, ModelAsset>();
    loaded.forEach((a) => { if (a) byId.set(a.id, a); });
    const sceneChanged = !prev || prev.sceneId !== next.sceneId || !this.sceneAsset;
    this.sceneAsset = byId.get(scene.id) ?? null;
    this.treeAsset = byId.get(next.modelId) ?? null;
    const focusChanged = (prev?.focus ?? 'tree') !== (next.focus ?? 'tree');
    if (sceneChanged) this.applyScene(scene, env);
    else if (env) this.world.env = env;
    if (next.focus === 'character' && (sceneChanged || focusChanged)) this.applyFocus('character');
    else if (focusChanged) this.applyFocus('tree');
    const entities: Entity[] = [];
    if (this.sceneAsset) entities.push(createEntity('scene', this.sceneAsset, mat4(), { castShadow: false }));
    if (this.treeAsset) entities.push(createEntity('tree', this.treeAsset, mat4(), { castShadow: true }));
    const topper = byId.get(next.topperId);
    if (topper && this.treeAsset) {
      const socket = this.treeAsset.sockets.get('socket_top') ?? fromTRS(mat4(), [0, 2.4, 0], [0, 0, 0, 1], [1, 1, 1]);
      entities.push(createEntity('topper', topper, socket));
    }
    const old = this.itemEntities;
    this.itemEntities = new Map();
    for (const item of next.items) {
      if (item.visible === false) continue;
      const asset = byId.get(item.catalogId);
      if (!asset) continue;
      const isStatic = item.kind === 'skirt' || item.kind === 'lights' || item.kind === 'garland';
      const fromVisitor = item.source === 'message' && item.kind === 'ornament';
      const m = isStatic ? mat4() : transformMatrix(item.transform, item.kind, fromVisitor ? MESSAGE_ORNAMENT_BOOST : 1);
      const e = old.get(item.uid) ?? createEntity(`item:${item.uid}`, asset, m);
      e.asset = asset;
      e.matrix = m;
      e.pickable = !isStatic;
      e.castShadow = item.kind !== 'lights';
      e.highlight = this.mode === 'edit' && this.selected === item.uid;
      e.glow = fromVisitor;
      e.meta = { item };
      this.itemEntities.set(item.uid, e);
      entities.push(e);
    }
    this.character = null;
    const owl = byId.get('piril');
    if (owl && next.characterStage !== null) {
      const stage = Math.max(0, Math.min(4, next.characterStage));
      const ch = createEntity('piril', owl, fromTRS(mat4(), PIRIL_POS, quatFromEuler(0, -0.45, 0), [1.15, 1.15, 1.15]), { animated: true });
      const stages = (owl.data.nodes.find((n) => n.extras.role === 'character')?.extras.stages ?? {}) as Record<string, string[]>;
      const show = new Set(stages[String(stage)] ?? []);
      for (const n of owl.data.nodes) if (n.extras.role === 'accessory' && !show.has(n.name)) ch.hiddenNodes.add(n.name);
      ch.meta = { stage };
      this.character = ch;
      entities.push(ch);
    }
    if (this.ghost) entities.push(this.ghost);
    this.world.entities = entities;
    this.world.version++;
    this.extraLights = this.computeExtraLights(next, topper ?? null);
    this.world.extraLights = this.extraLights;
  }

  private applyScene(scene: SceneItem, env: World['env']) {
    const rig = rigFromScene(this.sceneAsset, scene.theme);
    this.world.rig = rig;
    this.world.env = env;
    const kinds = scene.theme.particles.filter((p) => ['snow', 'heavy_snow', 'bokeh', 'embers', 'smoke', 'sparkles', 'fog'].includes(p) && !(rig.sky.kind === 'interior' && (p === 'snow' || p === 'heavy_snow' || p === 'fog'))) as ParticleKind[];
    if (rig.emitters.smoke.length && !kinds.includes('smoke')) kinds.push('smoke');
    if (rig.emitters.embers.length && !kinds.includes('embers')) kinds.push('embers');
    if (!kinds.includes('sparkles')) kinds.push('sparkles');
    this.world.particles = [...kinds, ...(scene.theme.particles.filter((p) => ['stars', 'aurora', 'streaks'].includes(p)) as unknown as ParticleKind[])];
    const l = scene.theme.lights.map((h) => hexToLinear(h));
    this.world.particleColors = [l[0] ?? [1, 1, 1], l[1] ?? l[0] ?? [1, 1, 1], l[2] ?? l[0] ?? [1, 1, 1]];
    const c = rig.camera;
    const deg = Math.PI / 180;
    this.limitMap = LIMITS[scene.id] ?? null;
    this.controls.setLimitMap(this.limitMap);
    this.controls.configure({ min: c.min, max: c.max, minElev: c.minElev * deg, maxElev: c.maxElev * deg }, c.distance, c.yaw, c.target, this.opts.intro !== false);
    this.controls.fitAspect(this.aspect, fovFor(this.aspect));
    this.renderer.fade = this.opts.intro === false ? 1 : 0;
  }

  private applyFocus(focus: 'tree' | 'character') {
    const deg = Math.PI / 180;
    if (focus === 'character') {
      this.controls.setLimitMap(null); // tablo ağaç merkezine göre hesaplı; Pırıl yakın çekimde gerekmez
      this.controls.configure({ min: 0.9, max: 2.8, minElev: -6 * deg, maxElev: 38 * deg }, 1.55, -0.45, [PIRIL_POS[0], 0.32, PIRIL_POS[2]], false);
      this.controls.autoSpeed = 0.12;
    } else if (this.sceneAsset) {
      const c = this.world.rig.camera;
      this.controls.setLimitMap(this.limitMap);
      this.controls.configure({ min: c.min, max: c.max, minElev: c.minElev * deg, maxElev: c.maxElev * deg }, c.distance, c.yaw, c.target, false);
      this.controls.fitAspect(this.aspect, fovFor(this.aspect));
      this.controls.autoSpeed = 0.06;
    }
  }

  private computeExtraLights(state: ViewerState, topper: ModelAsset | null): PointLight[] {
    const out: PointLight[] = [];
    const lights = state.items.find((i) => i.kind === 'lights' && i.visible !== false);
    if (lights) {
      const pal = catalogItem(lights.catalogId)?.palette ?? ['#ffd9a0'];
      const avg = pal.map(hexToLinear).reduce((a, c) => [a[0] + c[0] / pal.length, a[1] + c[1] / pal.length, a[2] + c[2] / pal.length], [0, 0, 0] as Vec3);
      [[0.62, 0.3], [1.05, 2.4], [1.5, 4.4], [1.9, 0.9]].forEach(([y, a], i) => {
        const r = 0.95 * (1 - y / 2.45) + 0.25;
        out.push({ pos: [Math.cos(a) * r, y, Math.sin(a) * r], color: avg, intensity: 0.55, range: 1.6, flicker: 0.12, seed: 40 + i });
      });
    }
    if (topper) {
      const emissive = topper.data.materials.some((m) => m.emissive.some((c) => c > 0.05));
      if (emissive) {
        const col = hexToLinear(catalogItem(state.topperId)?.palette[0] ?? '#ffe7a3');
        out.push({ pos: [0, 2.62, 0.08], color: col, intensity: 0.9, range: 1.8, flicker: 0.05, seed: 60 });
      }
    }
    if (state.characterStage !== null && state.characterStage >= 3) {
      out.push({ pos: [PIRIL_POS[0] + 0.12, 0.3, PIRIL_POS[2] + 0.2], color: hexToLinear('#ffcf7a'), intensity: 0.7, range: 1.3, flicker: 0.35, seed: 70 });
    }
    return out;
  }

  get aspect() {
    const c = this.opts.canvas;
    return Math.max(0.2, c.clientWidth / Math.max(1, c.clientHeight));
  }

  // ── Kip, seçim, yerleştirme ───────────────────────────────────────
  setMode(mode: 'view' | 'edit') {
    this.mode = mode;
    this.controls.setMode(mode);
    if (mode === 'view') this.select(null);
  }

  select(uid: string | null) {
    if (this.selected === uid) return;
    const prev = this.selected ? this.itemEntities.get(this.selected) : null;
    if (prev) prev.highlight = false;
    this.selected = uid;
    const e = uid ? this.itemEntities.get(uid) : null;
    if (e && this.mode === 'edit') e.highlight = true;
    this.world.version++;
    this.opts.onSelect?.(uid);
  }

  private placementPending = false;

  private ghostBoost = 1;

  /** source 'message': ziyaretçinin mektup süsü; önizleme, ağaçta göründüğü boyutta çizilir. */
  async beginPlacement(catalogId: string, kind: 'ornament' | 'gift', source: 'layout' | 'message' = 'layout') {
    this.ghostBoost = source === 'message' && kind === 'ornament' ? MESSAGE_ORNAMENT_BOOST : 1;
    this.placementPending = true;
    let asset: ModelAsset;
    try { asset = await this.assets.load(catalogId); } finally { this.placementPending = false; }
    this.cancelPlacement();
    const e = createEntity('ghost', asset, mat4(), { opacity: 0.6, castShadow: false, visible: false });
    this.ghost = e;
    this.ghostKind = kind;
    this.world.entities.push(e);
    this.world.version++;
    this.controls.setMode('edit');
    this.controls.autoRotate = false;
  }

  cancelPlacement() {
    if (!this.ghost) return;
    this.world.entities = this.world.entities.filter((x) => x !== this.ghost);
    this.ghost = null;
    this.ghostKind = null;
    this.world.version++;
    this.controls.setMode(this.mode);
    this.controls.autoRotate = this.opts.autoRotate !== false;
  }

  get placing() {
    return Boolean(this.ghost);
  }

  /** Dokunmatik cihazlarda seçilen noktayı onaydan önce hayalet olarak gösterir. */
  showGhostAt(t: Transform | null) {
    if (!this.ghost) return;
    this.ghost.visible = Boolean(t);
    if (t) this.ghost.matrix = transformMatrix(t, this.ghostKind ?? 'ornament', this.ghostBoost);
  }

  /** Ekran koordinatından (clientX/Y) dünya ışını. */
  ray(x: number, y: number): Ray {
    const r = this.opts.canvas.getBoundingClientRect();
    const nx = ((x - r.left) / r.width) * 2 - 1;
    const ny = -(((y - r.top) / r.height) * 2 - 1);
    const a = transformPoint(this.camera.invViewProj, [nx, ny, -1]);
    const b = transformPoint(this.camera.invViewProj, [nx, ny, 1]);
    return { origin: a, dir: v3.norm(v3.sub(b, a)) };
  }

  private hitHull(r: Ray): { point: Vec3; normal: Vec3 } | null {
    const hull = this.treeAsset?.hull;
    if (!hull) return null;
    const P = hull.positions, I = hull.indices;
    let best = Infinity, bi = -1;
    for (let i = 0; i < I.length; i += 3) {
      const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3;
      const t = rayTriangle(r, P.subarray(a, a + 3), P.subarray(b, b + 3), P.subarray(c, c + 3));
      if (t > 0 && t < best) { best = t; bi = i; }
    }
    if (bi < 0) return null;
    const point = v3.add(r.origin, v3.scale(r.dir, best));
    const radial = v3.norm([point[0], 0, point[2]]);
    return { point, normal: radial };
  }

  private hitGround(r: Ray): Vec3 | null {
    if (Math.abs(r.dir[1]) < 1e-4) return null;
    const t = -r.origin[1] / r.dir[1];
    if (t <= 0) return null;
    return v3.add(r.origin, v3.scale(r.dir, t));
  }

  private placementTransform(x: number, y: number, kind: ItemKind): Transform | null {
    const r = this.ray(x, y);
    if (kind === 'gift') {
      const g = this.hitGround(r);
      if (!g) return null;
      let rad = Math.hypot(g[0], g[2]);
      const ang = Math.atan2(g[2], g[0]);
      rad = Math.min(1.62, Math.max(0.98, rad));
      return { position: { x: round(Math.cos(ang) * rad), y: 0, z: round(Math.sin(ang) * rad) }, rotation: { x: 0, y: round(-ang + 0.6), z: 0 }, scale: 1 };
    }
    const h = this.hitHull(r);
    if (!h || h.point[1] < 0.32 || h.point[1] > 2.25) return null;
    const p = v3.sub(h.point, v3.scale(h.normal, 0.012));
    return { position: { x: round(p[0]), y: round(p[1]), z: round(p[2]) }, rotation: { x: 0, y: round(Math.atan2(h.normal[0], h.normal[2])), z: 0 }, scale: 1 };
  }

  pickItem(x: number, y: number): ViewerItem | null {
    const r = this.ray(x, y);
    let best = Infinity;
    let hit: ViewerItem | null = null;
    for (const e of this.itemEntities.values()) {
      if (!e.pickable || !e.visible) continue;
      const a = e.asset;
      const c = transformPoint(e.matrix, a.center);
      const s = Math.hypot(e.matrix[0], e.matrix[1], e.matrix[2]);
      const t = raySphere(r, c, Math.max(0.04, a.radius * s * 0.9));
      if (t >= 0 && t < best) { best = t; hit = (e.meta.item as ViewerItem) ?? null; }
    }
    if (hit) {
      const h = this.hitHull(r);
      if (h && hit.kind === 'ornament') {
        const dHull = v3.len(v3.sub(h.point, r.origin));
        if (dHull + 0.25 < best) return null;
      }
    }
    return hit;
  }

  private handleTap(x: number, y: number) {
    if (this.placementPending) return;
    if (this.ghost && this.ghostKind) {
      const t = this.placementTransform(x, y, this.ghostKind);
      if (t) this.opts.onPlace?.(t);
      return;
    }
    const item = this.pickItem(x, y);
    if (this.mode === 'edit') this.select(item?.uid ?? null);
    this.opts.onTap?.(item);
  }

  /** Seçili süsün ekrandaki merkezi verilen noktaya `px` CSS pikselinden yakın mı (parmakla tutmayı kolaylaştırır). */
  private nearSelected(x: number, y: number, px: number): boolean {
    const ent = this.selected ? this.itemEntities.get(this.selected) : undefined;
    if (!ent || !ent.visible) return false;
    const p = transformPoint(this.camera.viewProj, transformPoint(ent.matrix, ent.asset.center));
    if (!(p[2] > -1 && p[2] < 1)) return false;
    const r = this.opts.canvas.getBoundingClientRect();
    return Math.hypot(r.left + ((p[0] + 1) / 2) * r.width - x, r.top + ((1 - p[1]) / 2) * r.height - y) <= px;
  }

  private claimPointer(e: PointerEvent): boolean {
    if (this.mode !== 'edit' || !this.selected || this.ghost) return false;
    // Parmak küçük süsü sık ıskalar: dokunmatikte seçili süsün çevresindeki geniş bir alandan da tutulabilir
    const onSelected = this.pickItem(e.clientX, e.clientY)?.uid === this.selected || this.nearSelected(e.clientX, e.clientY, e.pointerType === 'touch' ? 40 : 14);
    const item = onSelected ? (this.itemEntities.get(this.selected)?.meta.item as ViewerItem | undefined) : undefined;
    if (!item || item.source !== 'layout') return false;
    this.dragging = { uid: item.uid, pointerId: e.pointerId, kind: item.kind };
    this.opts.canvas.setPointerCapture?.(e.pointerId);
    return true;
  }

  private onDragDown = () => {};

  private onDragMove = (e: PointerEvent) => {
    if (this.ghost && this.ghostKind) {
      // Dokunmatikte parmak sürüklemesi sahneyi çevirir; hayalet yalnızca dokunulan yerde durur.
      // (Eskiden sürüklerken parmağı izliyor, "Burası ✓" ise dokunulan eski yere asıyordu.)
      if (e.pointerType === 'touch') return;
      const t = this.placementTransform(e.clientX, e.clientY, this.ghostKind);
      this.ghost.visible = Boolean(t);
      if (t) { this.ghost.matrix = transformMatrix(t, this.ghostKind, this.ghostBoost); }
      return;
    }
    if (!this.dragging || e.pointerId !== this.dragging.pointerId) return;
    const t = this.placementTransform(e.clientX, e.clientY, this.dragging.kind);
    const ent = this.itemEntities.get(this.dragging.uid);
    if (t && ent) {
      const prev = (ent.meta.item as ViewerItem).transform;
      const next: Transform = { ...t, rotation: this.dragging.kind === 'gift' ? prev.rotation : t.rotation, scale: prev.scale };
      ent.matrix = transformMatrix(next, this.dragging.kind);
      ent.meta = { ...ent.meta, pending: next };
    }
  };

  private onDragUp = (e: PointerEvent) => {
    if (!this.dragging || e.pointerId !== this.dragging.pointerId) return;
    const ent = this.itemEntities.get(this.dragging.uid);
    const pending = ent?.meta.pending as Transform | undefined;
    const uid = this.dragging.uid;
    this.dragging = null;
    if (pending) this.opts.onDragEnd?.(uid, pending);
  };

  // ── Döngü ─────────────────────────────────────────────────────────
  private onLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    cancelAnimationFrame(this.raf);
    this.opts.onContextLost?.(true);
  };

  private onRestored = async () => {
    this.renderer.restore();
    await this.assets.restore();
    if (this.state) {
      const s = this.state;
      this.state = null;
      this.sceneAsset = null;
      await this.setState(s);
    }
    this.lost = false;
    this.opts.onContextLost?.(false);
    this.loop();
  };

  resize() {
    const c = this.opts.canvas;
    const dpr = Math.min(window.devicePixelRatio || 1, this.renderer.quality.pixelRatio);
    const w = Math.max(1, Math.round(c.clientWidth * dpr));
    const h = Math.max(1, Math.round(c.clientHeight * dpr));
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    this.renderer.resize(w, h);
    this.controls.fitAspect(this.aspect, fovFor(this.aspect));
  }

  private loop = () => {
    if (this.destroyed || this.lost || !this.visible) return;
    cancelAnimationFrame(this.raf);
    this.raf = requestAnimationFrame((now) => {
      const minDt = 1000 / this.renderer.quality.fps - 2;
      if (now - this.last < minDt) { this.loop(); return; }
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      try {
        this.frameStep(dt, (now - this.start) / 1000);
      } catch (err) {
        console.error(err);
      }
      this.trackPerformance(dt);
      this.loop();
    });
  };

  private frameStep(dt: number, time: number) {
    this.controls.update(dt);
    this.renderer.fade = Math.min(1, this.renderer.fade + dt / 1.4);
    this.animateCharacter(time);
    const eye = this.controls.eye();
    const ground = this.world.rig.sky.kind === 'interior' ? 0.3 : 0.25;
    if (eye[1] < ground) eye[1] = ground;
    this.camera = makeCamera(eye, this.controls.target, fovFor(this.aspect), this.aspect);
    if (this.hoverAt && !this.ghost && !this.controls.interacting) {
      const item = this.pickItem(this.hoverAt.x, this.hoverAt.y);
      if ((item?.uid ?? null) !== this.hoverItem) {
        this.hoverItem = item?.uid ?? null;
        this.opts.onHover?.(item, this.hoverAt.x, this.hoverAt.y);
      }
    }
    this.renderer.render(this.world, this.camera, time);
  }

  private animateCharacter(time: number) {
    const ch = this.character;
    if (!ch) return;
    const head = ch.asset.data.nodes.find((n) => n.name === 'owl_head');
    const eyes = ch.asset.data.nodes.find((n) => n.name === 'owl_eyes');
    if (head) {
      const look = Math.sin(time * 0.37) * 0.5 + Math.sin(time * 0.11) * 0.25;
      const tilt = Math.sin(time * 0.53 + 1.3) * 0.12;
      const m = multiply(mat4(), head.local, fromTRS(mat4(), [0, 0, 0], quatFromEuler(0, look, tilt), [1, 1, 1]));
      ch.overrides.set('owl_head', m);
    }
    if (eyes) {
      if (time > this.blinkAt + 4.2) this.blinkAt = time + Math.random() * 2;
      const b = time - this.blinkAt;
      const sy = b > 0 && b < 0.16 ? Math.max(0.08, Math.abs(b - 0.08) / 0.08) : 1;
      const m = fromTRS(mat4(), [0, 0.01 * (1 - sy), 0], [0, 0, 0, 1], [1, sy, 1]);
      ch.overrides.set('owl_eyes', multiply(mat4(), eyes.local, m));
    }
    const breathe = 1 + Math.sin(time * 1.6) * 0.012;
    ch.matrix = fromTRS(mat4(), PIRIL_POS, quatFromEuler(0, -0.45, 0), [1.15, 1.15 * breathe, 1.15]);
  }

  private trackPerformance(dt: number) {
    if (!this.autoQuality) return;
    this.frameTimes.push(dt);
    if (this.frameTimes.length < 150) return;
    const avg = this.frameTimes.reduce((a, b) => a + b, 0) / this.frameTimes.length;
    this.frameTimes = [];
    const target = 1 / this.renderer.quality.fps;
    if (avg > target * 1.7 && this.qualityLevel !== 'low') {
      this.setQuality(this.qualityLevel === 'high' ? 'medium' : 'low');
      this.opts.onQualityChange?.(this.qualityLevel);
    }
  }

  setQuality(level: QualityLevel) {
    this.qualityLevel = level;
    this.renderer.setQuality(level);
    this.resize();
  }

  get quality() {
    return this.qualityLevel;
  }

  setAutoRotate(on: boolean) {
    this.controls.autoRotate = on;
  }

  /** Ağaç merkezli çekimlerde bu yönde kameranın sahne nesnelerine girmeden gidebileceği en uzak mesafe. */
  private safeDistance(yaw: number, elev: number): number {
    return limitAt(this.limitMap, yaw, elev);
  }

  /** Ekran görüntüsü: dikey 1080×1920 hikâye görseli (üst bilgi metniyle). */
  async snapshot(opts: { title: string; subtitle: string; footer: string; width?: number; height?: number }): Promise<Blob> {
    const w = opts.width ?? 1080, h = opts.height ?? 1920;
    const aspect = w / h;
    const fov = fovFor(aspect);
    const yaw = this.controls.yaw;
    const d = Math.min(Math.max(5.2, 1.45 / (Math.tan(fov / 2) * aspect) + 0.4), this.safeDistance(yaw, Math.asin(0.16)));
    const eye: Vec3 = [Math.sin(yaw) * d * 0.98, 1.15 + d * 0.16, Math.cos(yaw) * d * 0.98];
    const cam = makeCamera(eye, [0, 1.25, 0], fov, aspect);
    const time = (performance.now() - this.start) / 1000;
    const pixels = this.renderer.renderOffscreen(this.world, cam, time, w, h);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) img.data.set(pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    ctx.putImageData(img, 0, 0);
    const top = ctx.createLinearGradient(0, 0, 0, h * 0.28);
    top.addColorStop(0, 'rgba(4,5,10,0.78)');
    top.addColorStop(1, 'rgba(4,5,10,0)');
    ctx.fillStyle = top;
    ctx.fillRect(0, 0, w, h * 0.28);
    const bottom = ctx.createLinearGradient(0, h * 0.78, 0, h);
    bottom.addColorStop(0, 'rgba(4,5,10,0)');
    bottom.addColorStop(1, 'rgba(4,5,10,0.85)');
    ctx.fillStyle = bottom;
    ctx.fillRect(0, h * 0.78, w, h * 0.22);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#f6c661';
    ctx.font = `600 ${Math.round(w * 0.028)}px Inter, system-ui, sans-serif`;
    ctx.fillText('VELA GLOW TREE', w / 2, h * 0.07);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(w * 0.07)}px "Cormorant Garamond", Georgia, serif`;
    wrapText(ctx, opts.title, w / 2, h * 0.14, w * 0.84, w * 0.078);
    ctx.fillStyle = '#c9cfdd';
    ctx.font = `500 ${Math.round(w * 0.032)}px Inter, system-ui, sans-serif`;
    ctx.fillText(opts.subtitle, w / 2, h * 0.215);
    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round(w * 0.036)}px Inter, system-ui, sans-serif`;
    ctx.fillText(opts.footer, w / 2, h * 0.93);
    ctx.fillStyle = '#8c93a8';
    ctx.font = `500 ${Math.round(w * 0.026)}px "JetBrains Mono", ui-monospace, monospace`;
    ctx.fillText('velatree.lenstedreal.xyz', w / 2, h * 0.962);
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Görsel oluşturulamadı'))), 'image/png'));
  }

  /** Geçerli görüşü kaplamasız olarak verilen boyutta çizer (küçük görsel, kahraman görseli). */
  async capture(w: number, h: number, type = 'image/webp', quality = 0.9, opts: { distanceScale?: number; elevation?: number } = {}): Promise<Blob> {
    const aspect = w / h;
    const fov = fovFor(aspect);
    const fit = 1.35 / (Math.tan(fov / 2) * aspect) + 0.4;
    const el = opts.elevation ?? this.controls.elev;
    const t = this.controls.target;
    const yaw = this.controls.yaw;
    const d = Math.min(Math.max(this.controls.dist, fit) * (opts.distanceScale ?? 1), this.safeDistance(yaw, el));
    const eye: Vec3 = [t[0] + Math.sin(yaw) * Math.cos(el) * d, t[1] + Math.sin(el) * d, t[2] + Math.cos(yaw) * Math.cos(el) * d];
    const cam = makeCamera(eye, t, fov, aspect);
    const pixels = this.renderer.renderOffscreen(this.world, cam, (performance.now() - this.start) / 1000, w, h);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) img.data.set(pixels.subarray((h - 1 - y) * w * 4, (h - y) * w * 4), y * w * 4);
    ctx.putImageData(img, 0, 0);
    return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Görsel oluşturulamadı'))), type, quality));
  }

  debugStats() {
    return { ...this.renderer.stats, quality: this.qualityLevel, hdr: this.renderer.hdr, entities: this.world.entities.length, renderer: this.renderer.caps.renderer };
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.controls.dispose();
    this.observers.forEach((o) => o.disconnect());
    const c = this.opts.canvas;
    c.removeEventListener('webglcontextlost', this.onLost);
    c.removeEventListener('webglcontextrestored', this.onRestored);
    c.removeEventListener('pointerdown', this.onDragDown);
    c.removeEventListener('pointermove', this.onDragMove);
    c.removeEventListener('pointerup', this.onDragUp);
    c.removeEventListener('pointercancel', this.onDragUp);
    document.removeEventListener('visibilitychange', this.onVisibility);
    try {
      this.renderer.dispose();
      this.assets.dispose();
      this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    } catch { /* bağlam zaten kayıp */ }
  }
}

function wrapText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth: number, lineHeight: number) {
  const words = text.split(/\s+/);
  let line = '';
  let lines = 0;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, y + lines * lineHeight);
      line = w;
      lines++;
      if (lines >= 2) break;
    } else line = test;
  }
  if (lines < 2 && line) ctx.fillText(line, x, y + lines * lineHeight);
}

export { IDENTITY, invert, CHARACTER };
