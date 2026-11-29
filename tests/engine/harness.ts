// Motor test sayfası: başsız tarayıcıda sahne/küçük görsel üretimi ve ölçümler için.
import { Studio } from '../../client/src/engine/studio.ts';
import { TreeViewer, type ViewerState } from '../../client/src/engine/viewer.ts';

declare global { interface Window { __harness: unknown; __errors: string[] } }
window.__errors = [];
addEventListener('error', (e) => window.__errors.push(String(e.message)));

let viewer: TreeViewer | null = null;
let studio: Studio | null = null;

window.__harness = {
  async view(state: ViewerState, opts: { quality?: 'low' | 'medium' | 'high'; frames?: number; yaw?: number; dist?: number } = {}) {
    const canvas = document.getElementById('c') as HTMLCanvasElement;
    if (!viewer) viewer = await TreeViewer.create({ canvas, assetsBaseUrl: '/assets', quality: opts.quality ?? 'high', intro: false, autoRotate: false });
    else if (opts.quality) viewer.setQuality(opts.quality);
    const t0 = performance.now();
    await viewer.setState(state);
    // Test/ekran görüntüsü için kamera açısı ve uzaklığı sabitlenebilir
    const c = (viewer as unknown as { controls: { yaw: number; dist: number; goal: { yaw: number; dist: number } } }).controls;
    if (opts.yaw !== undefined) c.yaw = c.goal.yaw = opts.yaw;
    if (opts.dist !== undefined) c.dist = c.goal.dist = opts.dist;
    const loadMs = performance.now() - t0;
    await new Promise<void>((r) => { let n = 0; const f = () => (++n >= (opts.frames ?? 20) ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); });
    return { loadMs, ...viewer.debugStats() };
  },
  async snapshot() {
    if (!viewer) throw new Error('viewer yok');
    const blob = await viewer.snapshot({ title: 'Elif’in ağacı', subtitle: '128 süs · 1 Ocak 00:00’da açılıyor', footer: 'Sen de bir süs bırak ✦' });
    return new Uint8Array(await blob.arrayBuffer()).length;
  },
  async thumb(id: string, kind: string, size: number) {
    if (!studio) {
      const c = document.createElement('canvas');
      c.width = c.height = 4;
      studio = new Studio(c, '/assets');
    }
    const { pixels, width, height } = await studio.shot(id, kind, size);
    const out = document.createElement('canvas');
    out.width = width; out.height = height;
    const ctx = out.getContext('2d')!;
    const img = ctx.createImageData(width, height);
    img.data.set(pixels);
    ctx.putImageData(img, 0, 0);
    return out.toDataURL('image/webp', 0.86);
  },
  async capture(w: number, h: number, distanceScale = 1, elevation?: number) {
    if (!viewer) throw new Error('viewer yok');
    const blob = await viewer.capture(w, h, 'image/webp', 0.88, { distanceScale, elevation });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
    return btoa(bin);
  },
  pick(x: number, y: number) {
    return viewer?.pickItem(x, y)?.uid ?? null;
  },
};
