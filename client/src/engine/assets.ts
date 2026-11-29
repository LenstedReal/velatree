// Varlık kütüphanesi: GLB'leri indirir (ilerleme bildirimiyle), ayrıştırır, GPU'ya yükler ve
// önbellekte tutar. CPU kopyası saklanır; bağlam kaybından sonra GPU kaynakları yeniden kurulur.
import manifest from '../../../shared/asset-manifest.json' with { type: 'json' };
import { parseGLB, nodeWorld, type MaterialData, type ModelData } from './gltf.ts';
import { solidTexture, textureFromImage, type GL, type Texture } from './gpu.ts';
import { MODE } from './shaders.ts';
import { mat4, multiply, type Mat4, type Vec3 } from './math.ts';

export interface GpuMaterial {
  data: MaterialData;
  baseTex: Texture;
  emTex: Texture;
  mode: number;
  sheen: number;
  flicker: number;
  seed: number;
  pass: 'opaque' | 'mask' | 'blend';
}

export interface GpuPrimitive {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  instanceBuffer: WebGLBuffer;
  instanceCapacity: number;
  count: number;
  indexType: number;
  material: GpuMaterial;
  center: Vec3;
}

export interface ModelAsset {
  id: string;
  data: ModelData;
  meshes: GpuPrimitive[][];
  textures: Texture[];
  hull: { positions: Float32Array; indices: Uint16Array | Uint32Array } | null;
  sockets: Map<string, Mat4>;
  center: Vec3;
  radius: number;
  bytes: number;
}

interface ManifestEntry { url: string; v: string; bytes: number; tris: number }
const MANIFEST = manifest as unknown as { models: Record<string, ManifestEntry>; env: Record<string, { url: string; v: string }>; totalBytes: number };

export const INSTANCE_STRIDE = 20; // mat4 + vec4 renk (float)

export function modelInfo(id: string): ManifestEntry | undefined {
  return MANIFEST.models[id];
}

export class AssetLibrary {
  private models = new Map<string, Promise<ModelAsset>>();
  private ready = new Map<string, ModelAsset>();
  private envs = new Map<string, Promise<Texture>>();
  private envImages = new Map<string, ImageBitmap | HTMLImageElement>();
  white!: Texture;
  black!: Texture;
  progress = { loaded: 0, total: 0 };
  onProgress: ((loaded: number, total: number) => void) | null = null;

  private gl: GL;
  private baseUrl: string;
  constructor(gl: GL, baseUrl: string) {
    this.gl = gl;
    this.baseUrl = baseUrl;
    this.initDefaults();
  }

  private initDefaults() {
    this.white = solidTexture(this.gl, [255, 255, 255, 255]);
    this.black = solidTexture(this.gl, [0, 0, 0, 255]);
  }

  url(rel: string, v: string) {
    return `${this.baseUrl.replace(/\/$/, '')}/${rel}?v=${v}`;
  }

  has(id: string) {
    return this.ready.has(id);
  }

  get(id: string) {
    return this.ready.get(id) ?? null;
  }

  load(id: string): Promise<ModelAsset> {
    let p = this.models.get(id);
    if (!p) {
      const entry = MANIFEST.models[id];
      if (!entry) return Promise.reject(new Error(`Bilinmeyen model: ${id}`));
      this.progress.total += entry.bytes;
      p = this.fetchModel(id, entry).then((asset) => { this.ready.set(id, asset); return asset; });
      p.catch(() => this.models.delete(id));
      this.models.set(id, p);
    }
    return p;
  }

  private async fetchModel(id: string, entry: ManifestEntry): Promise<ModelAsset> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await fetch(this.url(entry.url, entry.v), { mode: 'cors', credentials: 'omit' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await readWithProgress(res, entry.bytes, (n) => this.bump(n));
        const data = parseGLB(buf);
        return await this.upload(id, data, buf.byteLength);
      } catch (e) {
        lastErr = e;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error(`Model yüklenemedi: ${id}`);
  }

  private bump(n: number) {
    this.progress.loaded += n;
    this.onProgress?.(this.progress.loaded, this.progress.total);
  }

  private async upload(id: string, data: ModelData, bytes: number): Promise<ModelAsset> {
    const gl = this.gl;
    const bitmaps = await Promise.all(data.images.map((b) => decodeImage(b)));
    const textures = bitmaps.map((img) => textureFromImage(gl, img, { srgb: true, mipmap: true, aniso: 4 }));
    const asset = this.build(id, data, textures, bytes);
    bitmaps.forEach((b) => { if ('close' in b) b.close(); });
    return asset;
  }

  private build(id: string, data: ModelData, textures: Texture[], bytes: number): ModelAsset {
    const gl = this.gl;
    const mats: GpuMaterial[] = data.materials.map((m, i) => {
      const ex = m.extras as Record<string, number | boolean | string>;
      let mode = 0;
      if (ex.foliage) mode |= MODE.foliage;
      if (ex.twinkle) mode |= MODE.twinkle | MODE.instEmissive;
      if (ex.twinkle === 2) mode |= MODE.hue;
      if (ex.instanceColor === 'emissive') mode |= MODE.instEmissive;
      if (ex.instanceColor === 'base') mode |= MODE.instBase;
      if (ex.sparkle) mode |= MODE.sparkle;
      if (ex.glass) mode |= MODE.glass;
      if (ex.additive) mode |= MODE.additive;
      if (ex.flicker) mode |= MODE.flicker;
      if (ex.snow) mode |= MODE.snow;
      if (ex.sheen) mode |= MODE.sheen;
      if (ex.mirror) mode |= MODE.mirror;
      if (ex.distant) mode |= MODE.distant;
      if (ex.rigid) mode |= MODE.rigid;
      const texOf = (t: number | null) => (t === null ? null : textures[data.textures[t] ?? -1] ?? null);
      return {
        data: m,
        baseTex: texOf(m.baseTex) ?? this.white,
        emTex: texOf(m.emissiveTex) ?? this.white,
        mode,
        sheen: Number(ex.sheen ?? 0),
        flicker: Number(ex.flicker ?? 0),
        seed: (i * 7.31 + id.length * 3.17) % 10,
        pass: m.alphaMode === 'BLEND' || ex.additive ? 'blend' : m.alphaMode === 'MASK' ? 'mask' : 'opaque',
      };
    });
    const meshes = data.meshes.map((mesh) => mesh.primitives.map((p) => {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const buffers: WebGLBuffer[] = [];
      const attr = (loc: number, arr: Float32Array, size: number) => {
        const b = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
        buffers.push(b);
      };
      attr(0, p.positions, 3);
      attr(1, p.normals, 3);
      attr(2, p.uvs, 2);
      if (p.colors) attr(3, p.colors, 4);
      else gl.disableVertexAttribArray(3);
      const inst = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, inst);
      gl.bufferData(gl.ARRAY_BUFFER, INSTANCE_STRIDE * 4, gl.DYNAMIC_DRAW);
      bindInstanceAttribs(gl, 0);
      const ib = gl.createBuffer()!;
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, p.indices, gl.STATIC_DRAW);
      buffers.push(ib);
      gl.bindVertexArray(null);
      const center: Vec3 = [(p.min[0] + p.max[0]) / 2, (p.min[1] + p.max[1]) / 2, (p.min[2] + p.max[2]) / 2];
      return { vao, buffers, instanceBuffer: inst, instanceCapacity: 1, count: p.indices.length, indexType: p.indices instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, material: mats[p.material] ?? mats[0], center };
    }));
    let hull: ModelAsset['hull'] = null;
    const sockets = new Map<string, Mat4>();
    data.nodes.forEach((n, i) => {
      if (n.extras.role === 'hull' && n.mesh !== null) {
        const prim = data.meshes[n.mesh].primitives[0];
        const w = nodeWorld(data, i);
        const pos = new Float32Array(prim.positions.length);
        for (let k = 0; k < pos.length; k += 3) {
          const x = prim.positions[k], y = prim.positions[k + 1], z = prim.positions[k + 2];
          pos[k] = w[0] * x + w[4] * y + w[8] * z + w[12];
          pos[k + 1] = w[1] * x + w[5] * y + w[9] * z + w[13];
          pos[k + 2] = w[2] * x + w[6] * y + w[10] * z + w[14];
        }
        hull = { positions: pos, indices: prim.indices };
      }
      if (n.extras.role === 'socket') sockets.set(n.name, nodeWorld(data, i));
    });
    const center: Vec3 = [(data.min[0] + data.max[0]) / 2, (data.min[1] + data.max[1]) / 2, (data.min[2] + data.max[2]) / 2];
    const radius = Math.hypot(data.max[0] - data.min[0], data.max[1] - data.min[1], data.max[2] - data.min[2]) / 2;
    return { id, data, meshes, textures, hull, sockets, center, radius, bytes };
  }

  env(sceneId: string): Promise<Texture> {
    let p = this.envs.get(sceneId);
    if (!p) {
      const e = MANIFEST.env[sceneId] ?? MANIFEST.env.aurora;
      p = fetch(this.url(e.url, e.v), { mode: 'cors', credentials: 'omit' })
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.blob(); })
        .then((b) => decodeImage(b))
        .then((img) => { this.envImages.set(sceneId, img); return textureFromImage(this.gl, img, { srgb: true, mipmap: true, repeat: true }); });
      p.catch(() => this.envs.delete(sceneId));
      this.envs.set(sceneId, p);
    }
    return p;
  }

  /** Bağlam geri geldiğinde: tüm GPU kaynaklarını CPU kopyalarından yeniden kurar. */
  async restore() {
    this.initDefaults();
    const entries = [...this.ready.entries()];
    this.models.clear();
    for (const [id, old] of entries) {
      const bitmaps = await Promise.all(old.data.images.map((b) => decodeImage(b)));
      const textures = bitmaps.map((img) => textureFromImage(this.gl, img, { srgb: true, mipmap: true, aniso: 4 }));
      const rebuilt = this.build(id, old.data, textures, old.bytes);
      Object.assign(old, rebuilt);
      this.models.set(id, Promise.resolve(old));
    }
    const envIds = [...this.envImages.keys()];
    this.envs.clear();
    for (const sid of envIds) {
      const img = this.envImages.get(sid)!;
      this.envs.set(sid, Promise.resolve(textureFromImage(this.gl, img, { srgb: true, mipmap: true, repeat: true })));
    }
  }

  dispose() {
    const gl = this.gl;
    for (const a of this.ready.values()) {
      for (const mesh of a.meshes) for (const p of mesh) { gl.deleteVertexArray(p.vao); p.buffers.forEach((b) => gl.deleteBuffer(b)); gl.deleteBuffer(p.instanceBuffer); }
      a.textures.forEach((t) => gl.deleteTexture(t.handle));
    }
    this.ready.clear();
    this.models.clear();
  }
}

export function bindInstanceAttribs(gl: GL, firstInstance: number) {
  const stride = INSTANCE_STRIDE * 4;
  const base = firstInstance * stride;
  for (let k = 0; k < 4; k++) {
    gl.enableVertexAttribArray(4 + k);
    gl.vertexAttribPointer(4 + k, 4, gl.FLOAT, false, stride, base + k * 16);
    gl.vertexAttribDivisor(4 + k, 1);
  }
  gl.enableVertexAttribArray(8);
  gl.vertexAttribPointer(8, 4, gl.FLOAT, false, stride, base + 64);
  gl.vertexAttribDivisor(8, 1);
}

async function readWithProgress(res: Response, expected: number, onChunk: (n: number) => void): Promise<ArrayBuffer> {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const b = await res.arrayBuffer();
    onChunk(b.byteLength);
    return b;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
    onChunk(value.byteLength);
  }
  if (expected && total < expected * 0.5) onChunk(0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out.buffer;
}

async function decodeImage(blob: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    } catch { /* Safari eski sürümleri seçenekleri desteklemeyebilir */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function socketMatrix(asset: ModelAsset | null, name: string): Mat4 {
  return asset?.sockets.get(name) ?? multiply(mat4(), mat4(), mat4());
}
