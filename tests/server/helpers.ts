import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { randomBytes } from 'node:crypto';
import { loadConfig } from '../../server/src/config/env.ts';
import { buildApp, buildDeps } from '../../server/src/app.ts';
import { createLogger, fixedClock, optionalImport } from '../../server/src/lib/util.ts';
import type { ExpressLike } from '../../server/src/http/kit.ts';

// Gerçek Express kuruluysa (CI / npm install sonrası) onu, değilse uyumlu test ikamesini kullan.
const real = await optionalImport<{ default: ExpressLike }>('express');
export const express: ExpressLike = real?.default ?? ((await import('../support/express-shim.ts')).default as unknown as ExpressLike);
export const EXPRESS_KIND = real ? 'gerçek express' : 'express test ikamesi';

export const START = Date.parse('2026-12-10T12:00:00+03:00'); // 2026 sezonu: açık dönem
export const WEBHOOK_SECRET = `whsec_${randomBytes(24).toString('base64')}`;

export async function startTestApp(env: Record<string, string> = {}, opts: { fetch?: typeof fetch; start?: number } = {}) {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const config = loadConfig({
    NODE_ENV: 'test',
    APP_BASE_URL: origin,
    LOG_LEVEL: 'error',
    MAIL_TRANSPORT: 'outbox',
    DB_DRIVER: 'memory',
    MESSAGE_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    DODO_PAYMENTS_WEBHOOK_KEY: WEBHOOK_SECRET,
    CRON_SECRET: 'cron-test-secret-123456',
    ...env,
  });
  const clock = fixedClock(opts.start ?? START);
  const deps = await buildDeps(config, { clock, scryptLn: 10, log: createLogger('error', {}, () => {}), fetch: opts.fetch });
  server.on('request', buildApp(deps, express));
  return {
    origin,
    deps,
    clock,
    client: () => new TestClient(origin),
    close: async () => {
      deps.limiter.stop();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

export type TestApp = Awaited<ReturnType<typeof startTestApp>>;

export interface Res {
  status: number;
  json: any;
  text: string;
  headers: Headers;
}

export class TestClient {
  readonly origin: string;
  readonly cookies = new Map<string, string>();
  csrf: string | null = null;

  constructor(origin: string) {
    this.origin = origin;
  }

  async req(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<Res> {
    const headers: Record<string, string> = { Accept: 'application/json', Origin: this.origin, ...extraHeaders };
    if (body !== undefined && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
    if (this.csrf && method !== 'GET') headers['X-CSRF-Token'] = this.csrf;
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    const res = await fetch(this.origin + path, { method, headers, redirect: 'manual', body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    for (const c of res.headers.getSetCookie()) {
      const [pair = ''] = c.split(';');
      const i = pair.indexOf('=');
      const k = pair.slice(0, i);
      if (/Max-Age=0|Expires=Thu, 01 Jan 1970/i.test(c)) this.cookies.delete(k);
      else this.cookies.set(k, pair.slice(i + 1));
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (json && typeof json.csrfToken === 'string') this.csrf = json.csrfToken;
    if (json?.session && typeof json.session.csrfToken === 'string') this.csrf = json.session.csrfToken;
    return { status: res.status, json, text, headers: res.headers };
  }

  get(path: string) { return this.req('GET', path); }
  post(path: string, body?: unknown, h?: Record<string, string>) { return this.req('POST', path, body ?? {}, h); }
  patch(path: string, body?: unknown) { return this.req('PATCH', path, body ?? {}); }
  put(path: string, body?: unknown) { return this.req('PUT', path, body ?? {}); }
  del(path: string, body?: unknown) { return this.req('DELETE', path, body); }
}

export async function latestLink(app: TestApp, tag: string): Promise<string> {
  const mail = (app.deps.mailer.outbox ?? []).find((m) => m.tag === tag);
  if (!mail) throw new Error(`E-posta bulunamadı: ${tag}`);
  const link = mail.text.match(/https?:\/\/\S+token=[\w-]+/)?.[0];
  if (!link) throw new Error('Bağlantı bulunamadı');
  return new URL(link).searchParams.get('token') as string;
}

export const PASSWORD = 'kuzey-isigi-2026';

export async function registerVerified(app: TestApp, email: string, name = 'Ayşe Kar') {
  const c = app.client();
  app.deps.limiter.reset('register:127.0.0.1'); // kayıt hız sınırı ayrı testte doğrulanır
  const r = await c.post('/api/v1/auth/register', { email, password: PASSWORD, displayName: name, acceptTerms: true, ageConfirmed: true });
  if (r.status !== 201) throw new Error(`Kayıt başarısız: ${r.status} ${r.text}`);
  const token = await latestLink(app, 'verify_email');
  const v = await c.post('/api/v1/auth/verify-email', { token });
  if (v.status !== 200) throw new Error(`Doğrulama başarısız: ${v.text}`);
  return c;
}

export const BASE_TREE = { modelId: 'tree_nordic_fir', sceneId: 'aurora', topperId: 'topper_star_classic' };
