// HTTP sunucusunu başlatır. Express modülü dışarıdan verilir: üretimde gerçek Express 5
// (server/src/main.ts), test ortamında paket yoksa uyumlu test ikamesi (tests/support).
import { createServer } from 'node:http';
import { loadConfig } from './config/env.ts';
import { buildApp, buildDeps } from './app.ts';
import { ensureDodoProducts } from './modules/billing/products.ts';
import type { ExpressLike } from './http/kit.ts';

export async function startServer(express: ExpressLike, label = 'express') {
  const config = loadConfig();
  const deps = await buildDeps(config);
  const { log } = deps;
  if (deps.db.kind === 'memory') log.warn('memory_database', { note: 'Veriler yalnızca bellekte tutuluyor; yeniden başlatınca silinir.' });
  if (deps.hasher.algorithm !== 'argon2id') log.warn('password_hasher', { algorithm: deps.hasher.algorithm });

  const app = buildApp(deps, express);
  const server = createServer(app);
  server.keepAliveTimeout = 65_000; // Render yük dengeleyicisinden uzun
  server.headersTimeout = 66_000;
  server.requestTimeout = 30_000;
  server.listen(config.port, config.host, () => {
    log.info('listening', { port: config.port, env: config.env, db: deps.db.kind, http: label, billing: config.billing.enabled, serveClient: config.client.serve });
    void ensureDodoProducts(deps); // ödeme ürünleri (DODO_PRODUCT_MAP girilmediyse)
  });

  let closing = false;
  const shutdown = (signal: string) => {
    if (closing) return;
    closing = true;
    log.info('shutdown', { signal });
    server.close(async () => {
      deps.limiter.stop();
      await deps.db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  return server;
}
