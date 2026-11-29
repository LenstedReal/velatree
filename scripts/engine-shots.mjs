// Motoru başsız Chrome'da çalıştırır: sahne ekran görüntüleri (artifacts/engine) ve
// isteğe bağlı katalog küçük görselleri (--thumbs → client/public/assets/thumbs/*.webp).
// Kullanım: node scripts/engine-shots.mjs [--thumbs [--only piril,orn_owl]] [--scenes aurora,frozen_lake]
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { writeThumbsManifest } from './thumbs-manifest.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };
const tmp = path.join(root, 'artifacts', 'harness');
await mkdir(tmp, { recursive: true });
await build({ entryPoints: [path.join(root, 'tests/engine/harness.ts')], bundle: true, format: 'esm', outfile: path.join(tmp, 'harness.js'), target: ['es2022'], logLevel: 'warning', nodePaths: [path.join(root, 'node_modules'), '/opt/npm-tools/node_modules'] });
await writeFile(path.join(tmp, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><link rel="icon" href="data:,"><style>html,body{margin:0;background:#000;overflow:hidden}canvas{display:block;width:100vw;height:100vh}</style></head><body><canvas id="c" tabindex="0"></canvas><script type="module" src="/harness.js"></script></body></html>');

const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const file = url.pathname.startsWith('/assets/') ? path.join(root, 'client/public', url.pathname) : path.join(tmp, url.pathname === '/' ? 'index.html' : url.pathname);
  try {
    await stat(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Access-Control-Allow-Origin': '*' });
    res.end(await readFile(file));
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: Number(opt('--w', 960)), height: Number(opt('--h', 640)) } });
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
page.on('response', (r) => { if (r.status() >= 400) logs.push(`[http ${r.status()}] ${new URL(r.url()).pathname}`); });
await page.goto(base);
await page.waitForFunction(() => window.__harness);

const outDir = path.join(root, 'artifacts', 'engine');
await mkdir(outDir, { recursive: true });
const { TREES, SCENES, TOPPERS, ORNAMENTS, GIFTS, EXTRAS } = await import(path.join(root, 'shared/catalog.ts'));

try {
  if (flag('--thumbs')) {
    const dir = path.join(root, 'client/public/assets/thumbs');
    await mkdir(dir, { recursive: true });
    const only = String(opt('--only', '')).split(',').filter(Boolean);
    const pick = (id) => !only.length || only.includes(id);
    const items = [...TREES, ...TOPPERS, ...ORNAMENTS, ...GIFTS, ...EXTRAS].filter((it) => pick(it.id));
    for (const it of items) {
      const url = await page.evaluate(([id, kind]) => window.__harness.thumb(id, kind, 256), [it.id, it.kind]);
      await writeFile(path.join(dir, `${it.id}.webp`), Buffer.from(url.split(',')[1], 'base64'));
      process.stdout.write('.');
    }
    if (pick('piril')) {
      const owl = await page.evaluate(() => window.__harness.thumb('piril', 'character', 256));
      await writeFile(path.join(dir, 'piril.webp'), Buffer.from(owl.split(',')[1], 'base64'));
    }
    console.log(`\n✓ ${items.length + (pick('piril') ? 1 : 0)} küçük görsel → client/public/assets/thumbs`);
  }
  if (flag('--thumbs') && !String(opt('--only', '')).length) {
    const dir = path.join(root, 'client/public/assets/thumbs');
    // Sahne küçük görselleri: vitrin süslemesiyle her sahne (512×320)
    const { SHOWCASE, showcaseItems } = await import(path.join(root, 'shared/showcase.ts'));
    const sc = showcaseItems();
    for (const s of SCENES) {
      await page.evaluate(([sid, it]) => window.__harness.view({ modelId: 'tree_nordic_fir', sceneId: sid, topperId: 'topper_star_classic', items: it, characterStage: 2 }, { quality: 'high', frames: 12 }), [s.id, sc]);
      const b64 = await page.evaluate(() => window.__harness.capture(512, 320, 1.08));
      await writeFile(path.join(dir, `scene_${s.id}.webp`), Buffer.from(b64, 'base64'));
      process.stdout.write('·');
    }
    console.log(`\n✓ ${SCENES.length} sahne görseli`);
    // Kahraman görselleri (landing): geniş ve dikey
    const heroDir = path.join(root, 'client/public/assets/hero');
    await mkdir(heroDir, { recursive: true });
    await page.evaluate(([it, sh]) => window.__harness.view({ ...sh, items: it }, { quality: 'high', frames: 16 }), [sc, SHOWCASE]);
    await writeFile(path.join(heroDir, 'hero-wide.webp'), Buffer.from(await page.evaluate(() => window.__harness.capture(1400, 1120, 0.98)), 'base64'));
    await writeFile(path.join(heroDir, 'hero-tall.webp'), Buffer.from(await page.evaluate(() => window.__harness.capture(900, 1400, 1.0)), 'base64'));
    console.log('✓ kahraman görselleri → client/public/assets/hero');
  }
  if (flag('--thumbs')) {
    const n = await writeThumbsManifest();
    console.log(`✓ görsel özetleri → shared/thumbs-manifest.json (${n.thumbs} + ${n.hero})`);
  }
  const scenes = (opt('--scenes', flag('--thumbs') ? '' : SCENES.map((s) => s.id).join(',')) || '').split(',').filter(Boolean);
  const tree = opt('--tree', 'tree_nordic_fir');
  const quality = opt('--quality', 'high');
  const items = JSON.parse(opt('--items', 'null')) ?? [
    { uid: 'l1', catalogId: 'lights_warm', kind: 'lights', transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: 1 }, source: 'layout' },
    { uid: 'g1', catalogId: 'garland_gold', kind: 'garland', transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: 1 }, source: 'layout' },
    { uid: 's1', catalogId: 'skirt_knit', kind: 'skirt', transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: 1 }, source: 'layout' },
    ...ORNAMENTS.slice(0, 22).map((o, i) => {
      const y = 0.45 + ((i * 0.37) % 1) * 1.55, a = i * 2.39996, r = 0.95 * (1 - y / 2.45) + 0.03;
      return { uid: `o${i}`, catalogId: o.id, kind: 'ornament', transform: { position: { x: Math.cos(a) * r, y, z: Math.sin(a) * r }, rotation: { x: 0, y: Math.atan2(Math.cos(a), Math.sin(a)), z: 0 }, scale: 1 }, source: 'message' };
    }),
    ...GIFTS.map((g, i) => { const a = 0.9 + i * 1.05, r = 1.15 + (i % 2) * 0.25; return { uid: `g${i}x`, catalogId: g.id, kind: 'gift', transform: { position: { x: Math.cos(a) * r, y: 0, z: Math.sin(a) * r }, rotation: { x: 0, y: -a, z: 0 }, scale: 1 }, source: 'message' }; }),
  ];
  for (const sceneId of scenes) {
    const yaw = opt('--yaw', undefined) === undefined ? undefined : Number(opt('--yaw'));
    const stats = await page.evaluate(([s, t, it, q, y]) => window.__harness.view({ modelId: t, sceneId: s, topperId: 'topper_star_classic', items: it, characterStage: 4 }, { quality: q, frames: 30, yaw: y ?? undefined }), [sceneId, tree, items, quality, yaw ?? null]);
    await page.screenshot({ path: path.join(outDir, `${sceneId}-${tree}-${quality}${yaw === undefined ? '' : `-y${yaw}`}.png`) });
    console.log(`✓ ${sceneId}: yükleme ${Math.round(stats.loadMs)} ms · ${stats.draws} çizim · ${stats.instances} örnek · ${Math.round(stats.triangles / 1000)}k üçgen · hdr=${stats.hdr}`);
  }
  if (flag('--story')) {
    const bytes = await page.evaluate(() => window.__harness.snapshot());
    console.log(`✓ hikâye görseli ${Math.round(bytes / 1024)} KB`);
  }
} finally {
  const errs = logs.filter((l) => /error|pageerror|^\[http /i.test(l));
  if (errs.length) console.log(errs.slice(0, 20).join('\n'));
  await browser.close();
  server.close();
}
