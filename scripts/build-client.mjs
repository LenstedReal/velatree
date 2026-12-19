// İstemci derlemesi (esbuild): hash'li paketler, satır içi yükleme ekranı,
// CSP özetleri, Cloudflare `_headers` ve ads.txt üretimi.
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { htmlSecurityHeaders } from '../shared/security-headers.ts';
import { rulesFromEnv, seasonState } from '../shared/season.ts';
import { LEGAL_DOCS, legalDocument, withLanding } from './static-pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist/client');
const env = process.env;
const pub = {
  APP_NAME: env.PUBLIC_APP_NAME || 'Vela Glow Tree',
  APP_URL: (env.PUBLIC_APP_URL || 'https://velatree.lenstedreal.xyz').replace(/\/$/, ''),
  SUPPORT_EMAIL: env.PUBLIC_SUPPORT_EMAIL || 'velaglowtree@gmail.com',
  ASSETS_BASE_URL: env.PUBLIC_ASSETS_BASE_URL || '/assets',
  ADSENSE_CLIENT: env.PUBLIC_ADSENSE_CLIENT || '',
  ADSENSE_SLOT_FOOTER: env.PUBLIC_ADSENSE_SLOT_FOOTER || '',
  // '1': AdSense'te Google'ın Avrupa onay mesajı (Privacy & messaging) yayında. Ancak o zaman AEA/BK/İsviçre
  // ziyaretçilerinde rıza Google'a bırakılır; değilse herkese sitenin kendi penceresi gösterilir (güvenli varsayılan).
  ADSENSE_CMP: env.PUBLIC_ADSENSE_CMP === '1',
  LEGAL_NAME: env.PUBLIC_LEGAL_NAME || '',
  LEGAL_ADDRESS: env.PUBLIC_LEGAL_ADDRESS || '',
  LEGAL_EMAIL: env.PUBLIC_LEGAL_EMAIL || '',
  KVKK_EMAIL: env.PUBLIC_KVKK_EMAIL || '',
  TURNSTILE_SITE_KEY: env.PUBLIC_TURNSTILE_SITE_KEY || '',
  VERSION: (env.CF_PAGES_COMMIT_SHA || env.RENDER_GIT_COMMIT || 'dev').slice(0, 7),
};
const prod = env.NODE_ENV !== 'development';

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

const shared = { bundle: true, minify: prod, target: ['es2022', 'safari16'], legalComments: 'none', logLevel: 'warning', nodePaths: [path.join(root, 'node_modules'), '/opt/npm-tools/node_modules'] };

// 1) Yükleme ekranı (satır içi IIFE)
const boot = await build({ ...shared, entryPoints: [path.join(root, 'client/src/boot/boot.ts')], format: 'iife', write: false, define: { __PUBLIC__: JSON.stringify({ TURNSTILE_SITE_KEY: env.PUBLIC_TURNSTILE_SITE_KEY || '' }) } });
const bootJs = boot.outputFiles[0].text.trim();
const bootHash = createHash('sha256').update(bootJs).digest('base64');

// 2) Uygulama
const app = await build({
  ...shared,
  entryPoints: { app: path.join(root, 'client/src/main.tsx') },
  outdir: path.join(out, 'assets'),
  entryNames: '[name]-[hash]',
  chunkNames: 'chunk-[hash]',
  format: 'esm',
  splitting: true,
  jsx: 'automatic',
  metafile: true,
  loader: { '.md': 'text' },
  define: { __PUBLIC__: JSON.stringify(pub), 'process.env.NODE_ENV': JSON.stringify(prod ? 'production' : 'development') },
});
const outputs = Object.keys(app.metafile.outputs).map((f) => path.relative(out, path.join(root, f)).split(path.sep).join('/'));
const js = outputs.find((f) => /^assets\/app-.*\.js$/.test(f));
const css = outputs.find((f) => /^assets\/app-.*\.css$/.test(f));
// Girişin statik içe aktardığı ortak paketler önceden yüklenir (şelale yok); motor paketi dinamik kalır.
const entryMeta = Object.entries(app.metafile.outputs).find(([f]) => /assets[\/]app-.*\.js$/.test(f))?.[1];
const preloads = (entryMeta?.imports ?? []).filter((i) => i.kind === 'import-statement').map((i) => `/${path.relative(out, path.join(root, i.path)).split(path.sep).join('/')}`);

// 3) HTML
const season = seasonState(Date.now(), rulesFromEnv(env)).id; // yükleme ekranı canlı değeri /api/v1/season'dan günceller
let html = await readFile(path.join(root, 'client/index.html'), 'utf8');
html = html
  .replaceAll('%APP_NAME%', pub.APP_NAME)
  .replaceAll('%APP_URL%', pub.APP_URL)
  .replaceAll('%SEASON%', season)
  .replaceAll('%VERSION%', pub.VERSION)
  .replace('%CSS%', css ? `<link rel="stylesheet" href="/${css}" />` : '')
  .replace('%JS%', js ? [...preloads.map((p) => `<link rel="modulepreload" href="${p}" />`), `<script type="module" src="/${js}"></script>`].join('\n    ') : '')
  .replace('%BOOT_JS%', () => bootJs);
// Yasal metinlerin asıl adresi kök çatı sitedir (scripts/build-hub.mjs); uygulamadaki kopyalar oraya kanonik verir.
const siteUrl = (env.PUBLIC_SITE_URL || 'https://lenstedreal.xyz').replace(/\/$/, '');
// Ham HTML içerik (scripts/static-pages.mjs): ana sayfanın amacı ve yasal metinler JavaScript'siz de okunur.
// /legal/<belge> isteği Cloudflare'de legal/<belge>.html dosyasından sunulur; uygulama yine aynı şekilde açılır.
await writeFile(path.join(out, 'index.html'), withLanding(html, pub));
await mkdir(path.join(out, 'legal'), { recursive: true });
for (const [doc, title] of LEGAL_DOCS) {
  const source = await readFile(path.join(root, `client/src/legal/${doc}.md`), 'utf8');
  await writeFile(path.join(out, 'legal', `${doc}.html`), legalDocument(html, pub, doc, title, source, siteUrl));
}

// 4) Statik dosyalar
await cp(path.join(root, 'client/public'), out, { recursive: true });

// 5) Cloudflare statik dosya başlıkları (_headers)
const assetsOrigin = /^https?:\/\//.test(pub.ASSETS_BASE_URL) ? new URL(pub.ASSETS_BASE_URL).origin : undefined;
const headers = htmlSecurityHeaders({ assetsOrigin, adsense: Boolean(pub.ADSENSE_CLIENT), turnstile: Boolean(pub.TURNSTILE_SITE_KEY), inlineScriptHashes: [bootHash], reportOnly: env.PUBLIC_CSP_MODE === 'report-only', upgradeInsecure: true });
const block = (pattern, h) => `${pattern}\n${Object.entries(h).map(([k, v]) => `  ${k}: ${v}`).join('\n')}\n`;
await writeFile(
  path.join(out, '_headers'),
  [
    block('/*', { ...headers, 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }),
    block('/assets/*', { 'Cache-Control': 'public, max-age=31536000, immutable' }),
    block('/index.html', { 'Cache-Control': 'no-cache' }),
    block('/legal/*', { 'Cache-Control': 'no-cache' }),
    block('/sw.js', { 'Cache-Control': 'no-cache' }),
    block('/icons/*', { 'Cache-Control': 'public, max-age=604800' }),
  ].join('\n'),
);
// _redirects YOK: site Worker'ı (edge/site/wrangler.toml) tek sayfa uygulaması kipindedir; bilinmeyen
// yolları index.html ile yanıtlar. /api/* yalnızca Worker'a gider (run_worker_first).
await writeFile(path.join(out, 'csp-boot-hash.txt'), `sha256-${bootHash}\n`);
if (pub.ADSENSE_CLIENT) await writeFile(path.join(out, 'ads.txt'), `google.com, ${pub.ADSENSE_CLIENT.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);

const files = await readdir(path.join(out, 'assets'));
console.log(`✓ İstemci derlendi → dist/client (${files.length} paket, boot ${(bootJs.length / 1024).toFixed(1)} KB)`);
