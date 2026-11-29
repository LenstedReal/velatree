// İleri (forward) HDR işleyici: gölge haritası → gökyüzü → opak → alfa-maske → parçacıklar →
// saydam (arkadan öne) → MSAA çözümleme → bloom → ACES birleşim. Örnekleme (instancing) ile
// aynı modelin tüm kopyaları tek çizim çağrısında gider.
import { bindInstanceAttribs, INSTANCE_STRIDE, type GpuPrimitive } from './assets.ts';
import { capabilities, colorTarget, depthTarget, disposeTarget, Program, type Capabilities, type GL, type RenderTarget } from './gpu.ts';
import { invert, lookAt, mat4, multiply, ortho, type Mat4, type Vec3 } from './math.ts';
import { BLOOM_DOWN_FS, BLOOM_UP_FS, COMPOSITE_FS, DEPTH_FS, DEPTH_VS, FULLSCREEN_VS, MESH_FS, MESH_VS, MODE, PARTICLE_FS, PARTICLE_VS, SKY_FS } from './shaders.ts';
import type { Entity, ParticleKind, World } from './world.ts';
import type { QualityLevel } from './caps.ts';

export type { QualityLevel };

export interface QualityProfile {
  level: QualityLevel;
  pixelRatio: number;
  msaa: number;
  shadowSize: number;
  bloom: boolean;
  particleScale: number;
  maxPoints: number;
  fps: number;
}

export const PROFILES: Record<QualityLevel, Omit<QualityProfile, 'level'>> = {
  high: { pixelRatio: 2, msaa: 4, shadowSize: 2048, bloom: true, particleScale: 1, maxPoints: 12, fps: 60 },
  medium: { pixelRatio: 1.5, msaa: 4, shadowSize: 1024, bloom: true, particleScale: 0.6, maxPoints: 10, fps: 60 },
  low: { pixelRatio: 1, msaa: 0, shadowSize: 0, bloom: false, particleScale: 0.3, maxPoints: 6, fps: 30 },
};

export interface Camera {
  view: Mat4;
  proj: Mat4;
  viewProj: Mat4;
  invViewProj: Mat4;
  eye: Vec3;
  target: Vec3;
}

interface Batch {
  key: string;
  prim: GpuPrimitive;
  buffer: WebGLBuffer;
  capacity: number;
  data: Float32Array;
  count: number;
  entity: Entity | null;
  glow: boolean;
  castShadow: boolean;
  dynamic: boolean;
  depth: number;
  seen: number;
}

const PARTICLE_TYPE: Record<ParticleKind, number> = { snow: 0, heavy_snow: 1, bokeh: 2, embers: 3, smoke: 4, sparkles: 5, fog: 6 };
const PARTICLE_COUNT: Record<ParticleKind, number> = { snow: 1600, heavy_snow: 3200, bokeh: 28, embers: 140, smoke: 96, sparkles: 280, fog: 72 };

export class Renderer {
  readonly caps: Capabilities;
  quality: QualityProfile;
  private mesh!: Program;
  private meshMask!: Program;
  private depth!: Program;
  private sky!: Program;
  private particle!: Program;
  private bloomDown!: Program;
  private bloomUp!: Program;
  private composite!: Program;
  private msaaTarget: RenderTarget | null = null;
  private hdrTarget: RenderTarget | null = null;
  private bloomTargets: RenderTarget[] = [];
  private shadow: RenderTarget | null = null;
  private emptyVao!: WebGLVertexArrayObject;
  private dummyShadow!: RenderTarget;
  private particleBuffers = new Map<ParticleKind, { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; count: number }>();
  private batches = new Map<string, Batch>();
  private batchVersion = -1;
  private frame = 0;
  private lightViewProj = mat4();
  width = 1;
  height = 1;
  fade = 0;
  stats = { draws: 0, instances: 0, triangles: 0 };

  private gl: GL;
  constructor(gl: GL, quality: QualityLevel) {
    this.gl = gl;
    this.caps = capabilities(gl);
    this.quality = { level: quality, ...PROFILES[quality] };
    this.init();
  }

  private init() {
    const gl = this.gl;
    this.mesh = new Program(gl, MESH_VS, MESH_FS);
    this.meshMask = new Program(gl, MESH_VS, MESH_FS, ['ALPHA_MASK']);
    this.depth = new Program(gl, DEPTH_VS, DEPTH_FS);
    this.sky = new Program(gl, FULLSCREEN_VS, SKY_FS);
    this.particle = new Program(gl, PARTICLE_VS, PARTICLE_FS);
    this.bloomDown = new Program(gl, FULLSCREEN_VS, BLOOM_DOWN_FS);
    this.bloomUp = new Program(gl, FULLSCREEN_VS, BLOOM_UP_FS);
    this.composite = new Program(gl, FULLSCREEN_VS, COMPOSITE_FS);
    this.emptyVao = gl.createVertexArray()!;
    this.dummyShadow = depthTarget(gl, 1);
    gl.vertexAttrib4f(3, 1, 1, 1, 1);
    this.batches.clear();
    this.batchVersion = -1;
    this.particleBuffers.clear();
  }

  /** Bağlam geri yüklendiğinde programları ve hedefleri yeniden kurar. */
  restore() {
    this.msaaTarget = this.hdrTarget = this.shadow = null;
    this.bloomTargets = [];
    this.init();
    this.resize(this.width, this.height, true);
  }

  setQuality(level: QualityLevel) {
    this.quality = { level, ...PROFILES[level] };
    for (const p of this.particleBuffers.values()) { this.gl.deleteBuffer(p.buffer); this.gl.deleteVertexArray(p.vao); }
    this.particleBuffers.clear();
    this.resize(this.width, this.height, true);
  }

  get hdr() {
    return this.caps.hdr;
  }

  resize(w: number, h: number, force = false) {
    w = Math.max(1, Math.floor(w));
    h = Math.max(1, Math.floor(h));
    if (!force && w === this.width && h === this.height && this.hdrTarget) return;
    const gl = this.gl;
    this.width = w;
    this.height = h;
    disposeTarget(gl, this.msaaTarget);
    disposeTarget(gl, this.hdrTarget);
    this.bloomTargets.forEach((t) => disposeTarget(gl, t));
    this.bloomTargets = [];
    this.msaaTarget = null;
    const fmt = this.caps.hdr ? 'hdr' : 'ldr';
    const samples = Math.min(this.quality.msaa, this.caps.msaa);
    try {
      if (samples > 0) this.msaaTarget = colorTarget(gl, w, h, fmt, true, samples);
    } catch {
      this.msaaTarget = null;
    }
    this.hdrTarget = colorTarget(gl, w, h, fmt, !this.msaaTarget);
    if (this.caps.hdr && this.quality.bloom) {
      let bw = w >> 1, bh = h >> 1;
      for (let i = 0; i < 5 && bw > 4 && bh > 4; i++) {
        this.bloomTargets.push(colorTarget(gl, bw, bh, 'hdr', false));
        bw >>= 1; bh >>= 1;
      }
    }
    const shadowSize = this.quality.shadowSize;
    if (shadowSize && (!this.shadow || this.shadow.width !== shadowSize)) {
      disposeTarget(gl, this.shadow);
      this.shadow = depthTarget(gl, shadowSize);
    } else if (!shadowSize) {
      disposeTarget(gl, this.shadow);
      this.shadow = null;
    }
  }

  // ── Örnek tamponları ──────────────────────────────────────────────
  private lastWorld: World | null = null;

  private collect(world: World, cam: Camera) {
    const versionChanged = world.version !== this.batchVersion || world !== this.lastWorld;
    this.lastWorld = world;
    this.frame++;
    const touched = new Set<Batch>();
    const tmp = mat4();
    const nodeMat = mat4();
    const visit = (e: Entity, rebuild: boolean) => {
      const data = e.asset.data;
      // Parlayan (ziyaretçi) süsler kendi ortak gruplarında toplanır: kare başına yeniden hesaplanmaz
      const groupKey = e.animated || e.highlight || e.opacity < 1 ? e.id : `${e.glow ? '*g' : '*'}${e.castShadow ? 's' : 'n'}`;
      const stack: Array<[number, Mat4]> = data.roots.map((r) => [r, e.matrix]);
      while (stack.length) {
        const [ni, parent] = stack.pop()!;
        const node = data.nodes[ni];
        if (e.hiddenNodes.has(node.name)) continue;
        const local = e.overrides.get(node.name) ?? node.local;
        const world = multiply(mat4(), parent, local);
        if (node.mesh !== null && node.extras.role !== 'hull') {
          const prims = e.asset.meshes[node.mesh];
          for (const prim of prims) {
            if (prim.material.data.extras.hidden) continue;
            const key = `${e.asset.id}|${node.mesh}|${prims.indexOf(prim)}|${groupKey}`;
            let b = this.batches.get(key);
            if (!b) {
              b = { key, prim, buffer: this.gl.createBuffer()!, capacity: 0, data: new Float32Array(INSTANCE_STRIDE * 8), count: 0, entity: null, glow: groupKey.startsWith('*g'), castShadow: e.castShadow, dynamic: false, depth: 0, seen: 0 };
              this.batches.set(key, b);
            }
            if (!rebuild && !touched.has(b)) { b.seen = this.frame; continue; }
            if (!touched.has(b)) { b.count = 0; touched.add(b); }
            b.seen = this.frame;
            b.entity = groupKey.startsWith('*') ? null : e;
            b.dynamic = e.animated || prim.material.pass === 'blend';
            const inst = node.instances;
            const n = inst ? inst.count : 1;
            ensure(b, b.count + n);
            for (let k = 0; k < n; k++) {
              const m = inst ? multiply(nodeMat, world, inst.matrices.subarray(k * 16, k * 16 + 16) as Mat4) : world;
              const off = (b.count + k) * INSTANCE_STRIDE;
              b.data.set(m, off);
              if (inst?.colors) b.data.set(inst.colors.subarray(k * 4, k * 4 + 4), off + 16);
              else { b.data[off + 16] = 1; b.data[off + 17] = 1; b.data[off + 18] = 1; b.data[off + 19] = 1; }
            }
            b.count += n;
          }
        }
        for (const c of node.children) stack.push([c, world]);
      }
      void tmp;
    };
    for (const e of world.entities) {
      if (!e.visible) continue;
      const dyn = e.animated || e.highlight || e.opacity < 1;
      if (versionChanged || dyn) visit(e, true);
      else visit(e, false);
    }
    // Saydam örnekleri her karede arkadan öne sırala
    for (const b of this.batches.values()) {
      if (b.seen !== this.frame) continue;
      if (b.prim.material.pass === 'blend' && b.count > 1) { sortBackToFront(b, cam.eye); touched.add(b); }
      if (b.prim.material.pass === 'blend') {
        const c = b.prim.center;
        let sx = 0, sy = 0, sz = 0;
        const step = Math.max(1, Math.floor(b.count / 8));
        let cnt = 0;
        for (let i = 0; i < b.count; i += step) {
          const o = i * INSTANCE_STRIDE;
          const d = b.data;
          sx += d[o] * c[0] + d[o + 4] * c[1] + d[o + 8] * c[2] + d[o + 12];
          sy += d[o + 1] * c[0] + d[o + 5] * c[1] + d[o + 9] * c[2] + d[o + 13];
          sz += d[o + 2] * c[0] + d[o + 6] * c[1] + d[o + 10] * c[2] + d[o + 14];
          cnt++;
        }
        b.depth = Math.hypot(sx / cnt - cam.eye[0], sy / cnt - cam.eye[1], sz / cnt - cam.eye[2]);
      }
    }
    const gl = this.gl;
    for (const b of touched) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
      const bytes = b.count * INSTANCE_STRIDE * 4;
      if (bytes > b.capacity) {
        b.capacity = Math.max(bytes, b.capacity * 2, INSTANCE_STRIDE * 4 * 4);
        gl.bufferData(gl.ARRAY_BUFFER, b.capacity, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, b.data, 0, b.count * INSTANCE_STRIDE);
    }
    // Kullanılmayan grupları temizle
    if (versionChanged) {
      for (const [k, b] of this.batches) if (b.seen !== this.frame) { gl.deleteBuffer(b.buffer); this.batches.delete(k); }
      this.batchVersion = world.version;
    } else {
      for (const b of this.batches.values()) if (b.seen !== this.frame && b.entity) b.count = 0;
    }
  }

  // ── Kare ─────────────────────────────────────────────────────────
  render(world: World, cam: Camera, time: number, target: RenderTarget | null = null) {
    const gl = this.gl;
    if (!this.hdrTarget) this.resize(this.width, this.height, true);
    this.stats = { draws: 0, instances: 0, triangles: 0 };
    this.collect(world, cam);
    const rig = world.rig;
    const points = this.lights(world, time);
    const shadowOn = Boolean(this.shadow && rig.shadow && rig.sunIntensity > 0.05);
    if (shadowOn) this.renderShadow(world, rig.sunDir);

    const main = this.msaaTarget ?? this.hdrTarget!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, main.fbo);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(rig.fogColor[0], rig.fogColor[1], rig.fogColor[2], 1);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const direct = this.caps.hdr ? 0 : 1;

    if (rig.sky.kind !== 'interior') this.drawSky(world, cam, time, direct);

    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.enable(gl.CULL_FACE);
    gl.disable(gl.BLEND);
    const ordered = [...this.batches.values()].filter((b) => b.count > 0 && b.seen === this.frame);
    const opaque = ordered.filter((b) => b.prim.material.pass === 'opaque' && !(b.entity && b.entity.opacity < 1));
    const mask = ordered.filter((b) => b.prim.material.pass === 'mask' && !(b.entity && b.entity.opacity < 1));
    const blend = ordered.filter((b) => b.prim.material.pass === 'blend' || (b.entity !== null && b.entity.opacity < 1)).sort((a, b) => b.depth - a.depth);

    for (const [prog, list] of [[this.mesh, opaque], [this.meshMask, mask]] as const) {
      if (!list.length) continue;
      prog.use();
      this.frameUniforms(prog, world, cam, time, points, shadowOn, direct);
      for (const b of list) this.drawBatch(prog, b, time);
    }

    this.drawParticles(world, cam, time, direct);

    if (blend.length) {
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      const prog = this.mesh.use();
      this.frameUniforms(prog, world, cam, time, points, shadowOn, direct);
      for (const b of blend) {
        const additive = (b.prim.material.mode & MODE.additive) !== 0;
        if (additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        else gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        this.drawBatch(prog, b, time);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.DEPTH_TEST);

    if (this.msaaTarget) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaaTarget.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.hdrTarget!.fbo);
      gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    this.post(world, time, target);
  }

  private post(world: World, time: number, target: RenderTarget | null) {
    const gl = this.gl;
    const out = target ? target.fbo : null;
    if (!this.caps.hdr) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.hdrTarget!.fbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, out);
      gl.blitFramebuffer(0, 0, this.width, this.height, 0, 0, target?.width ?? this.width, target?.height ?? this.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
      return;
    }
    gl.bindVertexArray(this.emptyVao);
    let bloomTex: WebGLTexture | null = null;
    if (this.bloomTargets.length) {
      this.bloomDown.use().i1('uSrc', 0).f1('uThreshold', 1.0);
      gl.activeTexture(gl.TEXTURE0);
      let src = this.hdrTarget!;
      this.bloomTargets.forEach((t, i) => {
        gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
        gl.viewport(0, 0, t.width, t.height);
        gl.bindTexture(gl.TEXTURE_2D, src.tex);
        this.bloomDown.f2('uTexel', 0.5 / src.width, 0.5 / src.height).f1('uPrefilter', i === 0 ? 1 : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        src = t;
      });
      this.bloomUp.use().i1('uSrc', 0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      for (let i = this.bloomTargets.length - 1; i > 0; i--) {
        const small = this.bloomTargets[i], big = this.bloomTargets[i - 1];
        gl.bindFramebuffer(gl.FRAMEBUFFER, big.fbo);
        gl.viewport(0, 0, big.width, big.height);
        gl.bindTexture(gl.TEXTURE_2D, small.tex);
        this.bloomUp.f2('uTexel', 0.5 / small.width, 0.5 / small.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.disable(gl.BLEND);
      bloomTex = this.bloomTargets[0].tex;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, out);
    gl.viewport(0, 0, target?.width ?? this.width, target?.height ?? this.height);
    const c = this.composite.use();
    c.i1('uHdr', 0).i1('uBloom', 1).f1('uBloomStrength', bloomTex ? (this.quality.level === 'high' ? 0.55 : 0.45) : 0).f1('uExposure', world.rig.exposure).f1('uVignette', 0.9).f1('uTime', time).f1('uFade', this.fade);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.hdrTarget!.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, bloomTex ?? this.hdrTarget!.tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE0);
  }

  private lights(world: World, time: number) {
    const max = this.quality.maxPoints;
    const pos = new Float32Array(12 * 4);
    const col = new Float32Array(12 * 3);
    const list = [...(world.extraLights ?? []), ...world.rig.points].slice(0, max);
    list.forEach((p, i) => {
      const f = p.flicker ? 1 + p.flicker * (Math.sin(time * 9.1 + p.seed * 13) * 0.5 + Math.sin(time * 23.7 + p.seed * 5) * 0.3 + Math.sin(time * 3.3 + p.seed) * 0.2) : 1;
      pos.set([p.pos[0], p.pos[1], p.pos[2], p.range], i * 4);
      col.set([p.color[0] * p.intensity * f, p.color[1] * p.intensity * f, p.color[2] * p.intensity * f], i * 3);
    });
    return { pos, col, count: list.length };
  }

  private frameUniforms(p: Program, world: World, cam: Camera, time: number, pts: { pos: Float32Array; col: Float32Array; count: number }, shadowOn: boolean, direct: number) {
    const gl = this.gl;
    const r = world.rig;
    p.m4('uViewProj', cam.viewProj).m4('uLightViewProj', this.lightViewProj).f1('uTime', time).f1('uWind', r.sky.kind === 'interior' ? 0.25 : 1)
      .f3('uCam', cam.eye).f3('uSunDir', r.sunDir).f3('uSunColor', r.sunColor).f3('uFillDir', r.fillDir).f3('uFillColor', r.fillColor)
      .f3('uHemiSky', r.hemiSky).f3('uHemiGround', r.hemiGround).i1('uPointCount', pts.count).f4v('uPointPos', pts.pos).f3v('uPointColor', pts.col)
      .f3('uFogColor', r.fogColor).f1('uFogDensity', r.fogDensity).f1('uFogGround', r.fogGround).f1('uEnvIntensity', r.envIntensity).f1('uEnvMaxLod', 7)
      .f1('uShadowOn', shadowOn ? 1 : 0).f1('uShadowTexel', this.shadow ? 1 / this.shadow.width : 0).f1('uExposure', r.exposure).f1('uDirect', direct)
      .i1('uBaseTex', 0).i1('uEmTex', 1).i1('uEnv', 2).i1('uShadow', 3);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, world.env?.handle ?? null);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, shadowOn && this.shadow ? this.shadow.tex : this.dummyShadow.tex);
    gl.activeTexture(gl.TEXTURE0);
  }

  private drawBatch(p: Program, b: Batch, time: number) {
    const gl = this.gl;
    const m = b.prim.material;
    const d = m.data;
    if (d.doubleSided) gl.disable(gl.CULL_FACE); else gl.enable(gl.CULL_FACE);
    const flick = m.flicker ? 1 + m.flicker * (Math.sin(time * 11.3 + m.seed * 7) * 0.45 + Math.sin(time * 27.1 + m.seed * 3) * 0.3 + Math.sin(time * 4.1 + m.seed) * 0.25) : 1;
    const e = b.entity;
    p.f4('uBase', d.base).f3('uEmissive', d.emissive).f1('uMetal', d.metal).f1('uRough', d.rough).f1('uEmStrength', d.emissiveStrength)
      .f1('uCutoff', d.alphaMode === 'MASK' ? d.cutoff : 0).f2('uTexSize', m.baseTex.width, m.baseTex.height).i1('uMode', m.mode).f1('uFlicker', flick).f1('uSheen', m.sheen)
      .f3('uHighlight', e?.highlight ? [0.35, 0.3, 0.12] : b.glow ? [0.22, 0.18, 0.07] : [0, 0, 0]).f1('uOpacity', e ? e.opacity : 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, m.baseTex.handle);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, m.emTex.handle);
    gl.bindVertexArray(b.prim.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
    bindInstanceAttribs(gl, 0);
    gl.drawElementsInstanced(gl.TRIANGLES, b.prim.count, b.prim.indexType, 0, b.count);
    this.stats.draws++;
    this.stats.instances += b.count;
    this.stats.triangles += (b.prim.count / 3) * b.count;
  }

  private renderShadow(world: World, sunDir: Vec3) {
    const gl = this.gl;
    const s = this.shadow!;
    const center: Vec3 = [0, 1.1, 0];
    const eye: Vec3 = [center[0] + sunDir[0] * 12, center[1] + sunDir[1] * 12, center[2] + sunDir[2] * 12];
    const view = lookAt(mat4(), eye, center, Math.abs(sunDir[1]) > 0.98 ? [0, 0, 1] : [0, 1, 0]);
    const proj = ortho(mat4(), -3.4, 3.4, -3.4, 3.4, 0.5, 26);
    multiply(this.lightViewProj, proj, view);
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.fbo);
    gl.viewport(0, 0, s.width, s.height);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(2, 4);
    const p = this.depth.use();
    p.m4('uLightViewProj', this.lightViewProj).i1('uBaseTex', 0);
    for (const b of this.batches.values()) {
      if (b.seen !== this.frame || !b.count || !b.castShadow || b.prim.material.pass === 'blend') continue;
      if (b.entity && b.entity.opacity < 1) continue;
      const m = b.prim.material;
      p.f1('uCutoff', m.data.alphaMode === 'MASK' ? m.data.cutoff : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, m.baseTex.handle);
      gl.bindVertexArray(b.prim.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, b.buffer);
      bindInstanceAttribs(gl, 0);
      gl.drawElementsInstanced(gl.TRIANGLES, b.prim.count, b.prim.indexType, 0, b.count);
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
  }

  private drawSky(world: World, cam: Camera, time: number, direct: number) {
    const gl = this.gl;
    const r = world.rig;
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.bindVertexArray(this.emptyVao);
    const has = (k: ParticleKind | 'stars' | 'aurora' | 'streaks') => (world.particles as string[]).includes(k);
    this.sky.use().m4('uInvViewProj', cam.invViewProj).f3('uCam', cam.eye).f3('uSkyTop', r.skyColors[0]).f3('uSkyMid', r.skyColors[1]).f3('uSkyLow', r.skyColors[2])
      .f3('uGlow', r.glow).f3('uMoonDir', r.sky.moon ?? [0, 1, 0]).f1('uMoonSize', r.sky.moon ? r.sky.moonSize ?? 1 : 0).f3('uSunDisc', r.sky.sun ?? [0, 1, 0]).f1('uSunOn', r.sky.sun ? 1 : 0)
      .f1('uTime', time).f1('uStars', has('stars') || r.sky.kind === 'night' || r.sky.kind === 'aurora' ? 1 : r.sky.kind === 'pastel' ? 0.6 : 0.25)
      .f1('uAurora', r.sky.kind === 'aurora' || has('aurora') ? 1 : 0).f1('uStreaks', has('streaks') ? 1 : 0).f1('uPastel', r.sky.kind === 'pastel' ? 1 : 0)
      .f3('uFogColor', r.fogColor).f1('uExposure', r.exposure).f1('uDirect', direct);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.depthMask(true);
  }

  private particleSystem(kind: ParticleKind) {
    let ps = this.particleBuffers.get(kind);
    if (!ps) {
      const gl = this.gl;
      const count = Math.max(8, Math.round(PARTICLE_COUNT[kind] * this.quality.particleScale));
      const seeds = new Float32Array(count * 4);
      let s = 1234567 + kind.length * 97;
      for (let i = 0; i < seeds.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; seeds[i] = s / 4294967296; }
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const buffer = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
      gl.bindVertexArray(null);
      ps = { vao, buffer, count };
      this.particleBuffers.set(kind, ps);
    }
    return ps;
  }

  private drawParticles(world: World, cam: Camera, time: number, direct: number) {
    const gl = this.gl;
    const kinds = world.particles.filter((k): k is ParticleKind => k in PARTICLE_TYPE);
    if (!kinds.length) return;
    const r = world.rig;
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    gl.enable(gl.DEPTH_TEST);
    const p = this.particle.use();
    const pointScale = this.height * 0.5 * cam.proj[5];
    p.m4('uViewProj', cam.viewProj).f3('uCam', cam.eye).f1('uTime', time).f1('uPointScale', pointScale);
    const bright = (c: Vec3, k: number): Vec3 => [c[0] * k, c[1] * k, c[2] * k];
    const snowCol: Vec3 = [Math.min(1.4, r.hemiSky[0] * 2 + r.sunColor[0] * 0.35 + 0.12), Math.min(1.4, r.hemiSky[1] * 2 + r.sunColor[1] * 0.35 + 0.14), Math.min(1.5, r.hemiSky[2] * 2 + r.sunColor[2] * 0.35 + 0.18)];
    const [l0, l1, l2] = world.particleColors;
    for (const kind of kinds) {
      const type = PARTICLE_TYPE[kind];
      const emit = new Float32Array(32);
      let emitCount = 0;
      if (kind === 'smoke') r.emitters.smoke.slice(0, 8).forEach((e, i) => { emit.set([e[0], e[1], e[2], 0.3], i * 4); emitCount++; });
      if (kind === 'embers') r.emitters.embers.slice(0, 8).forEach((e, i) => { emit.set(e, i * 4); emitCount++; });
      if ((kind === 'smoke' || kind === 'embers') && !emitCount) continue;
      const additive = kind === 'bokeh' || kind === 'embers' || kind === 'sparkles';
      if (additive) gl.blendFunc(gl.SRC_ALPHA, gl.ONE); else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      const settings: Record<ParticleKind, { size: number; speed: number; a: Vec3; b: Vec3; c: Vec3; vol: Vec3 }> = {
        snow: { size: 0.03, speed: 0.42, a: snowCol, b: snowCol, c: snowCol, vol: [18, 9, 18] },
        heavy_snow: { size: 0.04, speed: 0.9, a: snowCol, b: snowCol, c: snowCol, vol: [16, 9, 16] },
        bokeh: { size: 0.17, speed: 0, a: bright(l0, 1.1), b: bright(l1, 1.1), c: bright(l2, 1.1), vol: [0, 0, 0] },
        embers: { size: 0.03, speed: 0, a: [3.2, 1.2, 0.25], b: [1.6, 0.25, 0.05], c: [0, 0, 0], vol: [0, 0, 0] },
        smoke: { size: 0.55, speed: 0, a: bright(r.fogColor, 2.6).map((x) => Math.min(x + 0.05, 0.5)) as Vec3, b: [0, 0, 0], c: [0, 0, 0], vol: [0, 0, 0] },
        sparkles: { size: 0.045, speed: 0, a: bright(l0, 3), b: [3, 3, 3], c: [0, 0, 0], vol: [0, 0, 0] },
        fog: { size: 4.5, speed: 0, a: bright(r.fogColor, 2.2).map((x) => Math.min(x + 0.04, 0.6)) as Vec3, b: [0, 0, 0], c: [0, 0, 0], vol: [0, 0, 0] },
      };
      const st = settings[kind];
      p.i1('uType', type === 1 ? 0 : type).f3('uCenter', kind === 'snow' || kind === 'heavy_snow' ? cam.target : [0, 0, 0]).f3('uVolume', st.vol).f1('uSize', st.size).f1('uSpeed', st.speed)
        .f3('uColA', st.a).f3('uColB', st.b).f3('uColC', st.c).f4v('uEmit', emit).i1('uEmitCount', emitCount);
      const ps = this.particleSystem(kind);
      gl.bindVertexArray(ps.vao);
      gl.drawArrays(gl.POINTS, 0, ps.count);
    }
    void direct;
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  /** Hikâye görseli vb. için ekran dışı çizim; RGBA piksel döndürür (alttan üste). */
  renderOffscreen(world: World, cam: Camera, time: number, w: number, h: number): Uint8Array {
    const gl = this.gl;
    const prev = [this.width, this.height];
    const prevFade = this.fade;
    this.fade = 1;
    this.resize(w, h, true);
    const out = colorTarget(gl, w, h, 'ldr', false);
    this.render(world, cam, time, out);
    const pixels = new Uint8Array(w * h * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    disposeTarget(gl, out);
    this.fade = prevFade;
    this.resize(prev[0], prev[1], true);
    return pixels;
  }

  dispose() {
    const gl = this.gl;
    for (const b of this.batches.values()) gl.deleteBuffer(b.buffer);
    this.batches.clear();
    for (const p of this.particleBuffers.values()) { gl.deleteBuffer(p.buffer); gl.deleteVertexArray(p.vao); }
    [this.msaaTarget, this.hdrTarget, this.shadow, this.dummyShadow, ...this.bloomTargets].forEach((t) => disposeTarget(gl, t));
    [this.mesh, this.meshMask, this.depth, this.sky, this.particle, this.bloomDown, this.bloomUp, this.composite].forEach((p) => p.dispose());
  }
}

function ensure(b: Batch, count: number) {
  if (b.data.length >= count * INSTANCE_STRIDE) return;
  const next = new Float32Array(Math.max(count, Math.ceil(b.data.length / INSTANCE_STRIDE) * 2) * INSTANCE_STRIDE);
  next.set(b.data.subarray(0, b.count * INSTANCE_STRIDE));
  b.data = next;
}

function sortBackToFront(b: Batch, eye: Vec3) {
  const n = b.count;
  const S = INSTANCE_STRIDE;
  const c = b.prim.center;
  const order = new Array<[number, number]>(n);
  for (let i = 0; i < n; i++) {
    const o = i * S, d = b.data;
    const x = d[o] * c[0] + d[o + 4] * c[1] + d[o + 8] * c[2] + d[o + 12] - eye[0];
    const y = d[o + 1] * c[0] + d[o + 5] * c[1] + d[o + 9] * c[2] + d[o + 13] - eye[1];
    const z = d[o + 2] * c[0] + d[o + 6] * c[1] + d[o + 10] * c[2] + d[o + 14] - eye[2];
    order[i] = [x * x + y * y + z * z, i];
  }
  order.sort((a, b2) => b2[0] - a[0]);
  const copy = b.data.slice(0, n * S);
  for (let k = 0; k < n; k++) b.data.set(copy.subarray(order[k][1] * S, order[k][1] * S + S), k * S);
}

export function makeCamera(eye: Vec3, target: Vec3, fovY: number, aspect: number, near = 0.08, far = 260): Camera {
  const view = lookAt(mat4(), eye, target);
  const proj = new Float32Array(16);
  const f = 1 / Math.tan(fovY / 2);
  proj[0] = f / aspect; proj[5] = f; proj[10] = (far + near) / (near - far); proj[11] = -1; proj[14] = (2 * far * near) / (near - far);
  const viewProj = multiply(mat4(), proj, view);
  const invViewProj = invert(mat4(), viewProj) ?? mat4();
  return { view, proj, viewProj, invViewProj, eye, target };
}
