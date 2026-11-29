// Yalnızca yerel keşif testi (tests/e2e/explore.mjs) için: saati ileri alınabilen sunucu.
// /__qa/advance?ms=… ile sunucu saati kaydırılır; böylece aynı bellek veritabanında sezon
// açık → mühürler açık → sezon kapalı evreleri sırayla denenebilir. Üretimde kullanılmaz.
import { createServer } from 'node:http';
import { loadConfig } from '../../server/src/config/env.ts';
import { buildApp, buildDeps } from '../../server/src/app.ts';
import type { ExpressLike } from '../../server/src/http/kit.ts';

let offset = 0;
const clock = { now: () => Date.now() + offset, date: () => new Date(Date.now() + offset) };

let express: ExpressLike;
try {
  express = (await import('express')).default as unknown as ExpressLike;
} catch {
  express = (await import('./express-shim.ts')).default as unknown as ExpressLike;
}

const config = loadConfig();
if (config.isProd) throw new Error('qa-server yalnızca geliştirme ortamında çalışır.');
const deps = await buildDeps(config, { clock });
const app = buildApp(deps, express) as unknown as (req: unknown, res: unknown) => void;

createServer((req, res) => {
  if (req.url?.startsWith('/__qa/advance')) {
    offset += Number(new URL(req.url, 'http://qa').searchParams.get('ms') ?? 0);
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ offset, now: new Date(clock.now()).toISOString() }));
    return;
  }
  app(req, res);
}).listen(config.port, config.host);
