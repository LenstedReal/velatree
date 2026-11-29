// GLB (glTF 2.0 ikili) okuyucu. Desteklenenler: düğüm hiyerarşisi (TRS/matris), üçgen
// primitifleri, normalize tamsayı öznitelikleri, PBR metal-pürüzlülük malzemeleri,
// KHR_materials_emissive_strength, EXT_mesh_gpu_instancing (_COLOR özel özniteliği dahil),
// gömülü PNG/JPEG görseller ve extras alanları.
import { fromTRS, identity, mat4, multiply, type Mat4, type Vec3 } from './math.ts';

export interface PrimitiveData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors: Float32Array | null;
  indices: Uint16Array | Uint32Array;
  material: number;
  min: Vec3;
  max: Vec3;
}

export interface MaterialData {
  name: string;
  base: [number, number, number, number];
  metal: number;
  rough: number;
  emissive: Vec3;
  emissiveStrength: number;
  baseTex: number | null;
  emissiveTex: number | null;
  alphaMode: 'OPAQUE' | 'MASK' | 'BLEND';
  cutoff: number;
  doubleSided: boolean;
  extras: Record<string, unknown>;
}

export interface NodeData {
  name: string;
  local: Mat4;
  mesh: number | null;
  children: number[];
  parent: number;
  extras: Record<string, unknown>;
  instances: { matrices: Float32Array; colors: Float32Array | null; count: number } | null;
}

export interface ModelData {
  nodes: NodeData[];
  roots: number[];
  meshes: Array<{ name: string; primitives: PrimitiveData[] }>;
  materials: MaterialData[];
  images: Blob[];
  textures: number[]; // doku → görsel
  extras: Record<string, unknown>;
  min: Vec3;
  max: Vec3;
}

const COMP: Record<number, { ctor: typeof Float32Array | typeof Uint8Array | typeof Uint16Array | typeof Uint32Array | typeof Int8Array | typeof Int16Array; size: number; max: number }> = {
  5120: { ctor: Int8Array, size: 1, max: 127 },
  5121: { ctor: Uint8Array, size: 1, max: 255 },
  5122: { ctor: Int16Array, size: 2, max: 32767 },
  5123: { ctor: Uint16Array, size: 2, max: 65535 },
  5125: { ctor: Uint32Array, size: 4, max: 1 },
  5126: { ctor: Float32Array, size: 4, max: 1 },
};
const NCOMP: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

interface Gltf {
  asset: { version: string };
  scene?: number;
  scenes: Array<{ nodes: number[] }>;
  nodes: Array<{ name?: string; mesh?: number; children?: number[]; translation?: number[]; rotation?: number[]; scale?: number[]; matrix?: number[]; extras?: Record<string, unknown>; extensions?: Record<string, { attributes: Record<string, number> }> }>;
  meshes?: Array<{ name?: string; primitives: Array<{ attributes: Record<string, number>; indices?: number; material?: number; mode?: number }> }>;
  materials?: Array<{ name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[]; metallicFactor?: number; roughnessFactor?: number; baseColorTexture?: { index: number } }; emissiveFactor?: number[]; emissiveTexture?: { index: number }; alphaMode?: 'OPAQUE' | 'MASK' | 'BLEND'; alphaCutoff?: number; doubleSided?: boolean; extras?: Record<string, unknown>; extensions?: Record<string, { emissiveStrength?: number }> }>;
  accessors: Array<{ bufferView?: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean; min?: number[]; max?: number[] }>;
  bufferViews: Array<{ buffer: number; byteOffset?: number; byteLength: number; byteStride?: number }>;
  images?: Array<{ bufferView?: number; mimeType?: string; uri?: string }>;
  textures?: Array<{ source?: number }>;
  extras?: Record<string, unknown>;
  extensionsRequired?: string[];
}

const SUPPORTED = new Set(['EXT_mesh_gpu_instancing', 'KHR_materials_emissive_strength']);

export function parseGLB(buffer: ArrayBuffer): ModelData {
  const dv = new DataView(buffer);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('GLB değil');
  if (dv.getUint32(4, true) !== 2) throw new Error('Desteklenmeyen glTF sürümü');
  const jsonLen = dv.getUint32(12, true);
  if (dv.getUint32(16, true) !== 0x4e4f534a) throw new Error('GLB JSON parçası yok');
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLen))) as Gltf;
  let bin: Uint8Array<ArrayBuffer> = new Uint8Array(0);
  const binOff = 20 + jsonLen;
  if (binOff + 8 <= buffer.byteLength && dv.getUint32(binOff + 4, true) === 0x004e4942) {
    bin = new Uint8Array(buffer, binOff + 8, dv.getUint32(binOff, true)) as Uint8Array<ArrayBuffer>;
  }
  for (const ext of json.extensionsRequired ?? []) if (!SUPPORTED.has(ext)) throw new Error(`Desteklenmeyen glTF eklentisi: ${ext}`);

  const read = (index: number, asFloat = true): Float32Array | Uint16Array | Uint32Array => {
    const a = json.accessors[index];
    if (!a) throw new Error(`erişimci ${index} yok`);
    const n = NCOMP[a.type] ?? 1;
    const comp = COMP[a.componentType];
    if (!comp) throw new Error('bilinmeyen bileşen türü');
    if (a.bufferView === undefined) return new Float32Array(a.count * n);
    const view = json.bufferViews[a.bufferView];
    const start = bin.byteOffset + (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const stride = view.byteStride && view.byteStride !== n * comp.size ? view.byteStride : 0;
    let raw: ArrayLike<number>;
    if (!stride) {
      const aligned = start % comp.size === 0;
      raw = aligned ? new comp.ctor(bin.buffer, start, a.count * n) : new comp.ctor(bin.buffer.slice(start, start + a.count * n * comp.size));
    } else {
      const out = new comp.ctor(a.count * n);
      for (let i = 0; i < a.count; i++) {
        const row = new comp.ctor(bin.buffer.slice(start + i * stride, start + i * stride + n * comp.size));
        out.set(row, i * n);
      }
      raw = out;
    }
    if (!asFloat && (a.componentType === 5123 || a.componentType === 5125)) return raw as Uint16Array | Uint32Array;
    if (raw instanceof Float32Array) return raw;
    const f = new Float32Array(raw.length);
    const scale = a.normalized ? 1 / comp.max : 1;
    for (let i = 0; i < raw.length; i++) f[i] = a.normalized ? Math.max(raw[i] * scale, -1) : raw[i];
    return f;
  };

  const materials: MaterialData[] = (json.materials ?? []).map((m, i) => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const bc = pbr.baseColorFactor ?? [1, 1, 1, 1];
    const em = m.emissiveFactor ?? [0, 0, 0];
    return {
      name: m.name ?? `m${i}`,
      base: [bc[0], bc[1], bc[2], bc[3]],
      metal: pbr.metallicFactor ?? 1,
      rough: pbr.roughnessFactor ?? 1,
      emissive: [em[0], em[1], em[2]],
      emissiveStrength: m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1,
      baseTex: pbr.baseColorTexture ? pbr.baseColorTexture.index : null,
      emissiveTex: m.emissiveTexture ? m.emissiveTexture.index : null,
      alphaMode: m.alphaMode ?? 'OPAQUE',
      cutoff: m.alphaCutoff ?? 0.5,
      doubleSided: Boolean(m.doubleSided),
      extras: m.extras ?? {},
    };
  });
  if (!materials.length) materials.push({ name: 'default', base: [0.8, 0.8, 0.8, 1], metal: 0, rough: 0.6, emissive: [0, 0, 0], emissiveStrength: 1, baseTex: null, emissiveTex: null, alphaMode: 'OPAQUE', cutoff: 0.5, doubleSided: false, extras: {} });

  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const meshes = (json.meshes ?? []).map((mesh, mi) => ({
    name: mesh.name ?? `mesh${mi}`,
    primitives: mesh.primitives.filter((p) => (p.mode ?? 4) === 4).map((p) => {
      const positions = read(p.attributes.POSITION) as Float32Array;
      const count = positions.length / 3;
      const normals = p.attributes.NORMAL !== undefined ? (read(p.attributes.NORMAL) as Float32Array) : flatNormals(positions);
      const uvs = p.attributes.TEXCOORD_0 !== undefined ? (read(p.attributes.TEXCOORD_0) as Float32Array) : new Float32Array(count * 2);
      let colors: Float32Array | null = null;
      if (p.attributes.COLOR_0 !== undefined) {
        const c = read(p.attributes.COLOR_0) as Float32Array;
        if (c.length === count * 4) colors = c;
        else { colors = new Float32Array(count * 4); for (let i = 0; i < count; i++) { colors.set(c.subarray(i * 3, i * 3 + 3), i * 4); colors[i * 4 + 3] = 1; } }
      }
      let indices: Uint16Array | Uint32Array;
      if (p.indices !== undefined) indices = read(p.indices, false) as Uint16Array | Uint32Array;
      else { indices = count > 65535 ? new Uint32Array(count) : new Uint16Array(count); for (let i = 0; i < count; i++) indices[i] = i; }
      const acc = json.accessors[p.attributes.POSITION];
      const pmin: Vec3 = (acc.min as Vec3) ?? [0, 0, 0];
      const pmax: Vec3 = (acc.max as Vec3) ?? [0, 0, 0];
      return { positions, normals, uvs, colors, indices, material: p.material ?? 0, min: pmin, max: pmax };
    }),
  }));

  const nodes: NodeData[] = json.nodes.map((n, i) => {
    const local = mat4();
    if (n.matrix) local.set(n.matrix);
    else fromTRS(local, n.translation ?? [0, 0, 0], n.rotation ?? [0, 0, 0, 1], n.scale ?? [1, 1, 1]);
    let instances: NodeData['instances'] = null;
    const inst = n.extensions?.EXT_mesh_gpu_instancing;
    if (inst) {
      const t = read(inst.attributes.TRANSLATION) as Float32Array;
      const count = t.length / 3;
      const r = inst.attributes.ROTATION !== undefined ? (read(inst.attributes.ROTATION) as Float32Array) : null;
      const s = inst.attributes.SCALE !== undefined ? (read(inst.attributes.SCALE) as Float32Array) : null;
      const c = inst.attributes._COLOR !== undefined ? (read(inst.attributes._COLOR) as Float32Array) : null;
      const matrices = new Float32Array(count * 16);
      const m = mat4();
      for (let k = 0; k < count; k++) {
        fromTRS(m, t.subarray(k * 3, k * 3 + 3), r ? r.subarray(k * 4, k * 4 + 4) : [0, 0, 0, 1], s ? s.subarray(k * 3, k * 3 + 3) : [1, 1, 1]);
        matrices.set(m, k * 16);
      }
      instances = { matrices, colors: c, count };
    }
    return { name: n.name ?? `node${i}`, local, mesh: n.mesh ?? null, children: n.children ?? [], parent: -1, extras: n.extras ?? {}, instances };
  });
  nodes.forEach((n, i) => n.children.forEach((c) => { nodes[c].parent = i; }));

  const images = (json.images ?? []).map((img) => {
    if (img.bufferView === undefined) return new Blob();
    const v = json.bufferViews[img.bufferView];
    const bytes = new Uint8Array(bin.buffer, bin.byteOffset + (v.byteOffset ?? 0), v.byteLength);
    return new Blob([bytes.slice()], { type: img.mimeType ?? 'image/png' });
  });
  const textures = (json.textures ?? []).map((t) => t.source ?? 0);
  const roots = json.scenes[json.scene ?? 0]?.nodes ?? [];

  // Model sınırları (gizli düğümler hariç, örnekler dahil)
  const world = new Map<number, Mat4>();
  const tmp = mat4();
  const visit = (i: number, parent: Mat4) => {
    const w = multiply(mat4(), parent, nodes[i].local);
    world.set(i, w);
    const node = nodes[i];
    if (node.mesh !== null && node.extras.role !== 'hull') {
      for (const p of meshes[node.mesh]?.primitives ?? []) {
        if (materials[p.material]?.extras.hidden) continue;
        const mats = node.instances ? Array.from({ length: node.instances.count }, (_, k) => multiply(mat4(), w, node.instances!.matrices.subarray(k * 16, k * 16 + 16) as Mat4)) : [w];
        for (const m of mats) expandBounds(min, max, m, p.min, p.max);
      }
    }
    node.children.forEach((c) => visit(c, w));
  };
  roots.forEach((r) => visit(r, identity(tmp)));
  if (!Number.isFinite(min[0])) { min.fill(0); max.fill(0); }
  return { nodes, roots, meshes, materials, images, textures, extras: json.extras ?? {}, min, max };
}

function expandBounds(min: Vec3, max: Vec3, m: Mat4, a: Vec3, b: Vec3) {
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? b[0] : a[0], y = i & 2 ? b[1] : a[1], z = i & 4 ? b[2] : a[2];
    const wx = m[0] * x + m[4] * y + m[8] * z + m[12];
    const wy = m[1] * x + m[5] * y + m[9] * z + m[13];
    const wz = m[2] * x + m[6] * y + m[10] * z + m[14];
    if (wx < min[0]) min[0] = wx; if (wy < min[1]) min[1] = wy; if (wz < min[2]) min[2] = wz;
    if (wx > max[0]) max[0] = wx; if (wy > max[1]) max[1] = wy; if (wz > max[2]) max[2] = wz;
  }
}

function flatNormals(pos: Float32Array): Float32Array {
  const n = new Float32Array(pos.length);
  for (let i = 0; i < pos.length; i += 9) {
    const ax = pos[i + 3] - pos[i], ay = pos[i + 4] - pos[i + 1], az = pos[i + 5] - pos[i + 2];
    const bx = pos[i + 6] - pos[i], by = pos[i + 7] - pos[i + 1], bz = pos[i + 8] - pos[i + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    for (let k = 0; k < 3; k++) n.set([nx, ny, nz], i + k * 3);
  }
  return n;
}

/** Bir düğümün modele göre dünya matrisini hesaplar. */
export function nodeWorld(model: ModelData, index: number): Mat4 {
  const chain: number[] = [];
  for (let i = index; i >= 0; i = model.nodes[i].parent) chain.unshift(i);
  const out = mat4();
  for (const i of chain) multiply(out, out, model.nodes[i].local);
  return out;
}
