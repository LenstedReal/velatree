// Sahne durumu: varlık örnekleri (entity), ışık düzeni (rig) ve parçacık tanımları.
import type { ModelAsset } from './assets.ts';
import type { Texture } from './gpu.ts';
import { hexToLinear, mat4, type Mat4, type Vec3 } from './math.ts';

export interface PointLight { pos: Vec3; color: Vec3; intensity: number; range: number; flicker: number; seed: number }

export interface Rig {
  sky: { kind: 'aurora' | 'night' | 'interior' | 'sunset' | 'pastel'; moon?: Vec3; moonSize?: number; sun?: Vec3 };
  skyColors: [Vec3, Vec3, Vec3];
  glow: Vec3;
  sunDir: Vec3;
  sunColor: Vec3;
  sunIntensity: number;
  shadow: boolean;
  fillDir: Vec3;
  fillColor: Vec3;
  hemiSky: Vec3;
  hemiGround: Vec3;
  points: PointLight[];
  fogColor: Vec3;
  fogDensity: number;
  fogGround: number;
  exposure: number;
  camera: { target: Vec3; distance: number; min: number; max: number; minElev: number; maxElev: number; yaw: number };
  emitters: { smoke: Vec3[]; embers: Array<[number, number, number, number]> };
  envIntensity: number;
}

export type ParticleKind = 'snow' | 'heavy_snow' | 'bokeh' | 'embers' | 'smoke' | 'sparkles' | 'fog';

export interface Entity {
  id: string;
  asset: ModelAsset;
  matrix: Mat4;
  visible: boolean;
  castShadow: boolean;
  hiddenNodes: Set<string>;
  overrides: Map<string, Mat4>;
  highlight: boolean;
  /** Hafif, nabız gibi atan sıcak parıltı (ziyaretçi süsleri). Toplu çizimi bozmaz. */
  glow: boolean;
  opacity: number;
  pickable: boolean;
  animated: boolean;
  meta: Record<string, unknown>;
}

export function createEntity(id: string, asset: ModelAsset, matrix: Mat4 = mat4(), opts: Partial<Entity> = {}): Entity {
  return { id, asset, matrix, visible: true, castShadow: true, hiddenNodes: new Set(), overrides: new Map(), highlight: false, glow: false, opacity: 1, pickable: false, animated: false, meta: {}, ...opts };
}

export interface World {
  entities: Entity[];
  rig: Rig;
  env: Texture | null;
  particles: ParticleKind[];
  particleColors: [Vec3, Vec3, Vec3];
  extraLights?: PointLight[];
  version: number;
}

const v3 = (a: unknown, d: Vec3): Vec3 => (Array.isArray(a) && a.length >= 3 ? [Number(a[0]), Number(a[1]), Number(a[2])] : d);
const norm = (a: Vec3): Vec3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** Sahne GLB'sindeki rig düğümü + katalog teması → çalışma zamanı ışık düzeni. */
export function rigFromScene(asset: ModelAsset | null, theme: { sky: [string, string, string]; glow: string; lights: string[]; fog: number; exposure: number }): Rig {
  const node = asset?.data.nodes.find((n) => n.extras.role === 'rig');
  const r = (node?.extras.rig ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const sun = r.sun ?? {};
  const hemi = r.hemi ?? {};
  const fill = r.fill ?? {};
  const fog = r.fog ?? {};
  const cam = r.camera ?? {};
  const scale = (c: Vec3, k: number): Vec3 => [c[0] * k, c[1] * k, c[2] * k];
  return {
    sky: { kind: r.sky?.kind ?? 'night', moon: r.sky?.moon ? norm(v3(r.sky.moon, [0, 1, 0])) : undefined, moonSize: r.sky?.moonSize ?? (r.sky?.moon ? 1 : 0), sun: r.sky?.sun ? norm(v3(r.sky.sun, [0, 1, 0])) : undefined },
    skyColors: [hexToLinear(theme.sky[0]), hexToLinear(theme.sky[1]), hexToLinear(theme.sky[2])],
    glow: hexToLinear(theme.glow),
    sunDir: norm(v3(sun.dir, [0.3, 0.8, 0.4])),
    sunColor: scale(hexToLinear(sun.color ?? '#ffffff'), Number(sun.intensity ?? 1)),
    sunIntensity: Number(sun.intensity ?? 1),
    shadow: sun.shadow !== false,
    fillDir: norm(v3(fill.dir, [0, 0.4, 1])),
    fillColor: scale(hexToLinear(fill.color ?? '#000000'), Number(fill.intensity ?? 0)),
    hemiSky: scale(hexToLinear(hemi.sky ?? '#334455'), Number(hemi.intensity ?? 0.5)),
    hemiGround: scale(hexToLinear(hemi.ground ?? '#111111'), Number(hemi.intensity ?? 0.5)),
    points: (r.points ?? []).slice(0, 8).map((p: Record<string, unknown>, i: number) => ({ pos: v3(p.pos, [0, 1, 0]), color: hexToLinear(String(p.color ?? '#ffffff')), intensity: Number(p.intensity ?? 1), range: Number(p.range ?? 4), flicker: Number(p.flicker ?? 0), seed: i * 1.7 })),
    fogColor: hexToLinear(fog.color ?? theme.sky[1]),
    fogDensity: Number(fog.density ?? 0.03) * (0.6 + theme.fog * 2),
    fogGround: Number(fog.ground ?? 0),
    exposure: Number(r.exposure ?? theme.exposure ?? 1),
    camera: { target: v3(cam.target, [0, 1.15, 0]), distance: Number(cam.distance ?? 5.4), min: Number(cam.min ?? 2.4), max: Number(cam.max ?? 7.2), minElev: Number(cam.minElev ?? -4), maxElev: Number(cam.maxElev ?? 40), yaw: Number(cam.yaw ?? 0) },
    emitters: { smoke: (r.emitters?.smoke ?? []).map((p: unknown) => v3(p, [0, 0, 0])), embers: r.emitters?.embers ?? [] },
    envIntensity: r.sky?.kind === 'interior' ? 1.6 : 1.25,
  };
}
