// Stüdyo: katalog küçük görsellerini (thumbnail) ve tek model önizlemelerini üretir.
// Derleme zamanında scripts/render-thumbs.mjs bu sınıfı başsız tarayıcıda çalıştırır.
import { sceneById } from '../../../shared/catalog.ts';
import { AssetLibrary, type ModelAsset } from './assets.ts';
import { fromTRS, hexToLinear, mat4, type Vec3 } from './math.ts';
import { makeCamera, Renderer } from './renderer.ts';
import { createEntity, rigFromScene, type World } from './world.ts';

export class Studio {
  readonly renderer: Renderer;
  readonly assets: AssetLibrary;
  private gl: WebGL2RenderingContext;

  constructor(canvas: HTMLCanvasElement, assetsBaseUrl: string) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WEBGL2_UNAVAILABLE');
    this.gl = gl;
    this.renderer = new Renderer(gl, 'high');
    this.assets = new AssetLibrary(gl, assetsBaseUrl);
  }

  private world(): World {
    const rig = rigFromScene(null, sceneById('cozy_cabin')!.theme);
    rig.sky = { kind: 'interior' };
    rig.fogColor = hexToLinear('#0a0f1c');
    rig.fogDensity = 0;
    rig.sunDir = [-0.45, 0.75, 0.5];
    rig.sunColor = [2.4, 2.2, 2.0];
    rig.shadow = false;
    rig.fillDir = [0.7, 0.25, -0.6];
    rig.fillColor = [0.35, 0.5, 0.9];
    rig.hemiSky = [0.28, 0.3, 0.38];
    rig.hemiGround = [0.08, 0.07, 0.07];
    rig.points = [{ pos: [1.5, 2.5, 3], color: [1, 0.85, 0.7], intensity: 2.2, range: 12, flicker: 0, seed: 0 }];
    rig.exposure = 1.05;
    rig.envIntensity = 1.4;
    return { entities: [], rig, env: null, particles: [], particleColors: [[1, 1, 1], [1, 1, 1], [1, 1, 1]], version: 1 };
  }

  /** Bir katalog öğesini çerçeveleyip RGBA (üstten alta) piksel döndürür. */
  async shot(id: string, kind: string, size: number): Promise<{ pixels: Uint8Array; width: number; height: number }> {
    const world = this.world();
    world.env = await this.assets.env('cozy_cabin');
    const asset = await this.assets.load(id);
    const ents = [createEntity(id, asset, mat4())];
    if (kind === 'character') {
      // Beyaz tüyler stüdyo ışığında patlamasın: pozlama düşük, ortam yumuşak
      ents[0].hiddenNodes.add('acc_crown');
      world.rig.exposure = 0.6;
      world.rig.envIntensity = 1.0;
    }
    let focus: ModelAsset = asset;
    if (kind === 'lights' || kind === 'garland') {
      const tree = await this.assets.load('tree_nordic_fir');
      ents.unshift(createEntity('tree', tree, mat4()));
      focus = tree;
    }
    world.entities = ents;
    world.version++;
    const min = focus.data.min, max = focus.data.max;
    const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const hx = (max[0] - min[0]) / 2, hy = (max[1] - min[1]) / 2, hz = (max[2] - min[2]) / 2;
    const fov = (30 * Math.PI) / 180;
    const fill = kind === 'skirt' ? 0.92 : 0.84;
    const dist = Math.max(0.05, (Math.max(hy, hx, hz) / Math.tan(fov / 2)) / fill + Math.max(hx, hz) * 0.6);
    const elev = kind === 'skirt' ? 0.75 : kind === 'gift' ? 0.38 : kind === 'character' ? 0.12 : 0.2;
    const yaw = kind === 'gift' ? 0.6 : kind === 'character' ? -0.3 : 0.35;
    const eye: Vec3 = [center[0] + Math.sin(yaw) * Math.cos(elev) * dist, center[1] + Math.sin(elev) * dist, center[2] + Math.cos(yaw) * Math.cos(elev) * dist];
    const cam = makeCamera(eye, center, fov, 1, Math.max(0.005, dist * 0.04), dist * 12);
    void fromTRS;
    const raw = this.renderer.renderOffscreen(world, cam, 1.3, size, size);
    const pixels = new Uint8Array(raw.length);
    for (let y = 0; y < size; y++) pixels.set(raw.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4);
    return { pixels, width: size, height: size };
  }
}
