// Yörünge kontrolü: fare/dokunma/klavye. Sayfa kaydırmasıyla çakışmaz: görünüm kipinde
// dikey kaydırma sayfaya bırakılır (touch-action: pan-y), tekerlekle yakınlaştırma yalnızca
// Ctrl/⌘ (veya dokunmatik yüzey kıstırması) ile ya da düzenleme kipinde çalışır.
import { clamp, type Vec3 } from './math.ts';

export interface OrbitLimits { min: number; max: number; minElev: number; maxElev: number }
/** Sahneye özel güvenli mesafe tablosu (scripts/camera-limits.mjs üretir): satırlar yükseklik açısı (e0→e1, derece),
 *  sütunlar 360°'lik yatay açı. Kamera bu mesafeden uzağa gidip duvar, şömine, ev ya da tepe içine girmez. */
export interface CameraLimitMap { e0: number; e1: number; rows: number; cols: number; d: number[] }

/** Bu yöndeki en uzak güvenli kamera mesafesi; tablo yoksa sınırsız. Komşu örneklerin en küçüğü alınır (temkinli). */
export function limitAt(m: CameraLimitMap | null, yaw: number, elev: number): number {
  if (!m) return Infinity;
  const turn = (((yaw / (Math.PI * 2)) % 1) + 1) % 1;
  const i0 = Math.floor(turn * m.cols) % m.cols, i1 = (i0 + 1) % m.cols;
  const f = clamp(((elev * 180) / Math.PI - m.e0) / (m.e1 - m.e0), 0, 1) * (m.rows - 1);
  const j0 = Math.floor(f), j1 = Math.min(m.rows - 1, j0 + 1);
  const at = (i: number, j: number) => m.d[j * m.cols + i] ?? Infinity;
  return Math.min(at(i0, j0), at(i1, j0), at(i0, j1), at(i1, j1));
}

export interface ControlEvents {
  tap(x: number, y: number, pointerType: string): void;
  hover(x: number, y: number): void;
  leave(): void;
  wheelHint(): void;
  interact(): void;
}

export class OrbitControls {
  yaw = 0;
  elev = 0.17;
  dist = 5.4;
  target: Vec3 = [0, 1.15, 0];
  private goal = { yaw: 0, elev: 0.17, dist: 5.4 };
  private vel = { yaw: 0, elev: 0 };
  private pointers = new Map<number, { x: number; y: number; sx: number; sy: number; t: number }>();
  private pinchStart = 0;
  private pinchDist = 0;
  private lastInteract = 0;
  private intro: { from: { yaw: number; elev: number; dist: number }; start: number; dur: number } | null = null;
  limits: OrbitLimits = { min: 2.4, max: 7.2, minElev: -0.07, maxElev: 0.7 };
  private limitMap: CameraLimitMap | null = null;
  /** Engellere göre yumuşatılmış en uzak mesafe (engel yaklaşınca hemen kısalır, uzaklaşınca yavaşça açılır). */
  private reach = Infinity;
  autoRotate = true;
  autoSpeed = 0.06;
  captureWheel = false;
  enabled = true;
  /** Bu işaretçi kimliği düzenleyiciye aitse yörünge onu yok sayar. */
  claim: ((e: PointerEvent) => boolean) | null = null;
  private off: Array<() => void> = [];

  private el: HTMLElement;
  private events: ControlEvents;
  private reducedMotion: boolean;
  constructor(el: HTMLElement, events: ControlEvents, reducedMotion = false) {
    this.el = el;
    this.events = events;
    this.reducedMotion = reducedMotion;
    const on = <K extends keyof HTMLElementEventMap>(type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions) => {
      el.addEventListener(type, fn as EventListener, opts);
      this.off.push(() => el.removeEventListener(type, fn as EventListener, opts));
    };
    on('pointerdown', (e) => this.down(e));
    on('pointermove', (e) => this.move(e));
    on('pointerup', (e) => this.up(e));
    on('pointercancel', (e) => this.cancel(e));
    on('pointerleave', () => { if (!this.pointers.size) this.events.leave(); });
    on('wheel', (e) => this.wheel(e), { passive: false });
    on('keydown', (e) => this.key(e));
    on('contextmenu', (e) => e.preventDefault());
    el.style.touchAction = 'pan-y';
  }

  setMode(mode: 'view' | 'edit') {
    this.captureWheel = mode === 'edit';
    this.el.style.touchAction = mode === 'edit' ? 'none' : 'pan-y';
  }

  configure(limits: OrbitLimits, distance: number, yaw: number, target: Vec3, animateIntro: boolean) {
    this.limits = limits;
    this.target = target;
    this.goal = { yaw, elev: 0.16, dist: clamp(distance, limits.min, limits.max) };
    if (animateIntro && !this.reducedMotion) {
      this.intro = { from: { yaw: yaw - 0.9, elev: 0.5, dist: Math.min(limits.max + 2.5, distance + 3.2) }, start: performance.now(), dur: 2600 };
      Object.assign(this, this.intro.from);
    } else {
      this.yaw = this.goal.yaw; this.elev = this.goal.elev; this.dist = this.goal.dist;
    }
  }

  /** Dar ekranlarda ağacın tamamı görünsün diye minimum mesafe. */
  fitAspect(aspect: number, fovY: number) {
    const tanH = Math.tan(fovY / 2) * aspect;
    const need = 1.3 / Math.max(tanH, 0.1) + 0.4;
    if (this.goal.dist < need) this.goal.dist = clamp(need, this.limits.min, this.limits.max + 2.5);
  }

  private down(e: PointerEvent) {
    if (!this.enabled) return;
    if (this.claim?.(e)) return;
    this.el.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });
    this.intro = null;
    this.vel = { yaw: 0, elev: 0 };
    if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      this.pinchStart = Math.hypot(a.x - b.x, a.y - b.y);
      this.pinchDist = this.goal.dist;
    }
    this.touch();
  }

  private move(e: PointerEvent) {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse' && !e.buttons) this.events.hover(e.clientX, e.clientY);
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    if (this.pointers.size === 1) {
      const k = 2.6 / Math.max(this.el.clientHeight, 200);
      this.goal.yaw -= dx * k;
      this.goal.elev = clamp(this.goal.elev + dy * k * 0.8, this.limits.minElev, this.limits.maxElev);
      this.vel = { yaw: -dx * k * 0.5, elev: dy * k * 0.4 };
    } else if (this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (this.pinchStart > 0) this.goal.dist = clamp(this.pinchDist * (this.pinchStart / Math.max(d, 1)), this.limits.min, this.limits.max);
    }
    this.touch();
  }

  private up(e: PointerEvent) {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    this.pointers.delete(e.pointerId);
    const moved = Math.hypot(e.clientX - p.sx, e.clientY - p.sy);
    if (moved < 9 && performance.now() - p.t < 450 && !this.pointers.size) {
      this.vel = { yaw: 0, elev: 0 };
      this.events.tap(e.clientX, e.clientY, e.pointerType);
    }
    if (this.pointers.size < 2) this.pinchStart = 0;
    this.touch();
  }

  private cancel(e: PointerEvent) {
    this.pointers.delete(e.pointerId);
    this.vel = { yaw: 0, elev: 0 };
  }

  private wheel(e: WheelEvent) {
    if (!this.enabled) return;
    if (!this.captureWheel && !e.ctrlKey && !e.metaKey) { this.events.wheelHint(); return; }
    e.preventDefault();
    const scale = Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0012));
    this.goal.dist = clamp(this.goal.dist * scale, this.limits.min, this.limits.max);
    this.intro = null;
    this.touch();
  }

  private key(e: KeyboardEvent) {
    const step = 0.12;
    if (e.key === 'ArrowLeft') this.goal.yaw += step;
    else if (e.key === 'ArrowRight') this.goal.yaw -= step;
    else if (e.key === 'ArrowUp') this.goal.elev = clamp(this.goal.elev + step * 0.6, this.limits.minElev, this.limits.maxElev);
    else if (e.key === 'ArrowDown') this.goal.elev = clamp(this.goal.elev - step * 0.6, this.limits.minElev, this.limits.maxElev);
    else if (e.key === '+' || e.key === '=') this.goal.dist = clamp(this.goal.dist * 0.9, this.limits.min, this.limits.max);
    else if (e.key === '-' || e.key === '_') this.goal.dist = clamp(this.goal.dist * 1.1, this.limits.min, this.limits.max);
    else return;
    e.preventDefault();
    this.intro = null;
    this.touch();
  }

  private touch() {
    this.lastInteract = performance.now();
    this.events.interact();
  }

  get interacting() {
    return this.pointers.size > 0;
  }

  setLimitMap(map: CameraLimitMap | null) {
    this.limitMap = map;
    this.reach = Infinity;
  }

  maxDistanceAt(yaw: number, elev: number): number {
    return limitAt(this.limitMap, yaw, elev);
  }

  update(dt: number) {
    this.step(dt);
    const lim = this.maxDistanceAt(this.yaw, this.elev);
    if (!Number.isFinite(lim) || lim < this.reach) this.reach = lim;
    else this.reach += (lim - this.reach) * Math.min(1, dt * 2.5);
  }

  private step(dt: number) {
    const now = performance.now();
    if (this.intro) {
      const t = clamp((now - this.intro.start) / this.intro.dur, 0, 1);
      const e = 1 - Math.pow(1 - t, 3);
      this.yaw = this.intro.from.yaw + (this.goal.yaw - this.intro.from.yaw) * e;
      this.elev = this.intro.from.elev + (this.goal.elev - this.intro.from.elev) * e;
      this.dist = this.intro.from.dist + (this.goal.dist - this.intro.from.dist) * e;
      if (t >= 1) this.intro = null;
      return;
    }
    if (!this.pointers.size) {
      this.goal.yaw += this.vel.yaw;
      this.goal.elev = clamp(this.goal.elev + this.vel.elev, this.limits.minElev, this.limits.maxElev);
      const decay = Math.pow(0.0025, dt);
      this.vel.yaw *= decay; this.vel.elev *= decay;
      if (this.autoRotate && !this.reducedMotion && now - this.lastInteract > 5000) this.goal.yaw += this.autoSpeed * dt;
    }
    const k = 1 - Math.pow(0.0008, dt);
    this.yaw += (this.goal.yaw - this.yaw) * k;
    this.elev += (this.goal.elev - this.elev) * k;
    this.dist += (this.goal.dist - this.dist) * k;
  }

  /** Kameranın gerçekte durduğu mesafe: istenen mesafe, sahne nesnelerine girmeyecek kadar kısaltılır. */
  get viewDistance(): number {
    return Math.min(this.dist, this.reach, this.maxDistanceAt(this.yaw, this.elev) + 0.05);
  }

  eye(): Vec3 {
    const c = Math.cos(this.elev);
    const d = this.viewDistance;
    return [this.target[0] + Math.sin(this.yaw) * c * d, this.target[1] + Math.sin(this.elev) * d, this.target[2] + Math.cos(this.yaw) * c * d];
  }

  dispose() {
    this.off.forEach((f) => f());
    this.off = [];
  }
}
