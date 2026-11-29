// Express uygulaması: ara katman sırası güvenlik açısından önemlidir.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { AppConfig } from './config/env.ts';
import type { Deps } from './deps.ts';
import type { Database } from './db/types.ts';
import { createMemoryDatabase } from './db/memory.ts';
import { createMongoDatabase } from './db/mongo.ts';
import {
  RateLimiter, apiNotFound, clientIp, edgeOnly, errorHandler, originGuard, requestContext, requireJson, securityHeaders, type AppLike, type ExpressLike, type Handler,
} from './http/kit.ts';
import { createMailer } from './mail/mailer.ts';
import { createLogger, createSealer, systemClock, type Clock, type Logger } from './lib/util.ts';
import { createPasswordHasher } from './modules/auth/password.ts';
import { LoginGuard, loadSession, seasonGate } from './modules/auth/guards.ts';
import { createDodoClient } from './modules/billing/provider.ts';
import { registerAuthRoutes } from './modules/auth/routes.ts';
import { registerGoogleRoutes } from './modules/auth/google.ts';
import { registerPushRoutes } from './push/routes.ts';
import { vapidKeys } from './push/webpush.ts';
import { registerUserRoutes } from './modules/users/routes.ts';
import { registerTreeRoutes } from './modules/trees/routes.ts';
import { registerMessageRoutes } from './modules/messages/routes.ts';
import { registerModerationRoutes } from './modules/moderation/routes.ts';
import { registerSocialRoutes } from './modules/social/routes.ts';
import { registerWalletRoutes } from './modules/wallet/routes.ts';
import { registerCatalogRoutes } from './modules/catalog/routes.ts';
import { dodoWebhookHandler, registerBillingRoutes } from './modules/billing/routes.ts';
import { notifyUnlockHandler, registerSystemRoutes } from './modules/system/routes.ts';
import { htmlSecurityHeaders } from '../../shared/security-headers.ts';

export interface DepsOverrides {
  clock?: Clock;
  db?: Database;
  log?: Logger;
  fetch?: typeof fetch;
  scryptLn?: number;
}

export async function buildDeps(config: AppConfig, o: DepsOverrides = {}): Promise<Deps> {
  const log = o.log ?? createLogger(config.logLevel, { svc: 'velatree-api' });
  const clock = o.clock ?? systemClock;
  const db = o.db ?? (config.db.driver === 'mongo' ? await createMongoDatabase(config.db.uri as string, config.db.name, log, config.app.name) : createMemoryDatabase());
  const fetchImpl = o.fetch ?? fetch;
  return {
    config,
    db,
    log,
    clock,
    fetch: fetchImpl,
    mailer: await createMailer(config, log, fetchImpl),
    hasher: await createPasswordHasher(config.password.hasher, o.scryptLn),
    limiter: new RateLimiter(clock),
    loginGuard: new LoginGuard(clock),
    sealer: createSealer(config.secrets.messageKeys, config.secrets.messageKeyId),
    dodo: createDodoClient(config.billing, log, fetchImpl),
    push: vapidKeys(config.push.secret, config.push.subject),
  };
}

export function buildApp(deps: Deps, express: ExpressLike): AppLike {
  const { config, log } = deps;
  const app = express();
  app.disable('x-powered-by');

  // 1) Her istek: kimlik, güvenlik başlıkları, gerçek IP
  app.use(requestContext(log), securityHeaders(config), clientIp(config), edgeOnly(config));

  // 2) Ham gövde isteyen uçlar (JSON ayrıştırıcıdan ÖNCE)
  app.post('/api/v1/billing/webhooks/dodo', express.raw({ type: '*/*', limit: '256kb' }), dodoWebhookHandler(deps));
  app.post('/api/v1/internal/notify-unlock', notifyUnlockHandler(deps));

  // 3) API zinciri: Origin → JSON zorunluluğu → ayrıştırma → oturum → sezon kapısı → rotalar
  const api = express.Router();
  registerSystemRoutes(api, deps);
  registerAuthRoutes(api, deps);
  registerGoogleRoutes(api, deps);
  registerUserRoutes(api, deps);
  registerTreeRoutes(api, deps);
  registerMessageRoutes(api, deps);
  registerModerationRoutes(api, deps);
  registerSocialRoutes(api, deps);
  registerWalletRoutes(api, deps);
  registerCatalogRoutes(api, deps);
  registerBillingRoutes(api, deps);
  registerPushRoutes(api, deps);
  app.use('/api', originGuard(config), requireJson, express.json({ limit: '300kb' }), loadSession(deps), seasonGate(deps));
  app.use('/api/v1', api);
  app.use('/api', apiNotFound);

  // 4) Tek servis modu: derlenmiş site Express'ten sunulur (Cloudflare Pages kullanılmıyorsa)
  if (config.client.serve) {
    const dist = path.resolve(config.client.distDir);
    let bootHash: string[] = [];
    try {
      bootHash = [readFileSync(path.join(dist, 'csp-boot-hash.txt'), 'utf8').trim().replace(/^sha256-/, '')];
    } catch {
      /* istemci henüz derlenmemiş */
    }
    const assetsOrigin = /^https?:\/\//.test(config.assetsBaseUrl) ? new URL(config.assetsBaseUrl).origin : undefined;
    const htmlHeaders = htmlSecurityHeaders({ assetsOrigin, adsense: true, upgradeInsecure: config.isProd, inlineScriptHashes: bootHash });
    app.use(
      express.static(dist, {
        index: false,
        setHeaders: (res, file) => {
          if (/[\\/]assets[\\/].+-[A-Z0-9]{8}\.\w+$/.test(file) || /[\\/]models[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          else res.setHeader('Cache-Control', 'public, max-age=3600');
        },
      }),
    );
    // Kullanıcı adları nokta içerebilir (/u/elif.6423) — yalnızca gerçek dosya uzantıları SPA'yı atlar
    const STATIC_EXT = /\.(?:js|mjs|css|map|png|jpe?g|webp|avif|gif|svg|ico|glb|gltf|bin|ktx2|json|txt|xml|webmanifest|woff2?|ttf|mp3|ogg|wav|html)$/i;
    const spa: Handler = (req, res, next) => {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/assets/') || STATIC_EXT.test(req.path)) return next();
      res.sendFile(path.join(dist, 'index.html'), { headers: { ...htmlHeaders, 'Cache-Control': 'no-cache', 'Content-Type': 'text/html; charset=utf-8' } }, (err) => {
        if (err) next(err);
      });
    };
    app.use(spa);
  }

  // 5) Son: 404 ve hata işleyici
  app.use(apiNotFound);
  app.use(errorHandler(log));
  return app;
}
