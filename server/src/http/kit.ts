// Express ara katmanları ve yardımcıları: hata biçimi, güvenlik başlıkları, istemci IP'si,
// Origin koruması, JSON zorunluluğu, hız sınırlama, erişim günlüğü.
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ZodError, type ZodTypeAny, type infer as ZodInfer } from 'zod';
import type { AppConfig } from '../config/env.ts';
import type { SessionDoc, UserDoc } from '../db/models.ts';
import type { SeasonState } from '../../../shared/season.ts';
import { safeEqual, type Clock, type Logger } from '../lib/util.ts';

// ── Express şekline uyan minimal tipler (çalışma anında gerçek Express nesneleri gelir) ──
export interface RequestState {
  requestId: string;
  startedAt: number;
  clientIp: string;
  /** Kenarın (imzalı) bildirdiği iki harfli ülke kodu; yoksa boş. */
  country: string;
  user: UserDoc | null;
  session: SessionDoc | null;
  season: SeasonState | null;
}
export interface Req extends IncomingMessage {
  params: Record<string, string>;
  query: Record<string, unknown>;
  body: unknown;
  path: string;
  originalUrl: string;
  get(name: string): string | undefined;
  vg: RequestState;
}
export interface CookieOptions { httpOnly?: boolean; secure?: boolean; sameSite?: 'lax' | 'strict' | 'none'; path?: string; maxAge?: number }
export interface Res extends ServerResponse {
  status(code: number): Res;
  json(body: unknown): Res;
  set(field: string, value: string): Res;
  cookie(name: string, value: string, options?: CookieOptions): Res;
  clearCookie(name: string, options?: CookieOptions): Res;
  sendFile(file: string, options?: { headers?: Record<string, string> }, cb?: (err?: unknown) => void): void;
}
export type Next = (err?: unknown) => void;
export type Handler = (req: Req, res: Res, next: Next) => unknown;
export type ErrorHandler = (err: unknown, req: Req, res: Res, next: Next) => unknown;
export interface RouterLike {
  use(...args: unknown[]): RouterLike;
  get(path: string, ...handlers: Handler[]): RouterLike;
  post(path: string, ...handlers: Handler[]): RouterLike;
  put(path: string, ...handlers: Handler[]): RouterLike;
  patch(path: string, ...handlers: Handler[]): RouterLike;
  delete(path: string, ...handlers: Handler[]): RouterLike;
}
export interface AppLike extends RouterLike {
  (req: IncomingMessage, res: ServerResponse): void;
  set(key: string, value: unknown): AppLike;
  disable(key: string): AppLike;
}
export interface ExpressLike {
  (): AppLike;
  Router(): RouterLike;
  json(options?: { limit?: string; type?: string }): Handler;
  raw(options?: { limit?: string; type?: string }): Handler;
  static(root: string, options?: { index?: boolean | string; setHeaders?: (res: ServerResponse, file: string) => void; fallthrough?: boolean }): Handler;
}

// ── Hatalar ────────────────────────────────────────────────────────
export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  readonly headers: Record<string, string>;
  constructor(status: number, code: string, message: string, details?: unknown, headers: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

export const fail = {
  badRequest: (code = 'BAD_REQUEST', message = 'Bir şeyler eksik ya da hatalı görünüyor. Kontrol edip tekrar dener misin?', details?: unknown) => new HttpError(400, code, message, details),
  unauthenticated: (message = 'Bu işlem için giriş yapmalısın.') => new HttpError(401, 'UNAUTHENTICATED', message),
  forbidden: (code = 'FORBIDDEN', message = 'Bu işlem için yetkin yok.', details?: unknown) => new HttpError(403, code, message, details),
  notFound: (message = 'Aradığın kayıt bulunamadı.') => new HttpError(404, 'NOT_FOUND', message),
  conflict: (code: string, message: string, details?: unknown) => new HttpError(409, code, message, details),
  locked: (message: string, details?: unknown) => new HttpError(423, 'LOCKED', message, details),
  tooMany: (retryAfterSec: number, message = 'Biraz hızlı gittin! Bir dakika bekleyip tekrar dene.') =>
    new HttpError(429, 'RATE_LIMITED', message, { retryAfterSec }, { 'Retry-After': String(Math.max(1, Math.ceil(retryAfterSec))) }),
  unavailable: (code: string, message: string, details?: unknown) => new HttpError(503, code, message, details),
};

export const parse = <S extends ZodTypeAny>(schema: S, data: unknown): ZodInfer<S> => schema.parse(data ?? {});
export const send = (res: Res, status: number, body: unknown) => res.status(status).json(body);

export function errorHandler(log: Logger): ErrorHandler {
  return (err, req, res, _next) => {
    const rid = req.vg?.requestId ?? 'unknown';
    if (res.headersSent) {
      log.error('error_after_headers', { err, rid });
      res.end();
      return;
    }
    if (err instanceof ZodError) {
      send(res, 400, {
        error: {
          code: 'VALIDATION_ERROR',
          message: err.issues[0]?.message ?? 'Gönderilen bilgilerde düzeltilmesi gereken alanlar var.',
          requestId: rid,
          fields: err.issues.slice(0, 20).map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      });
      return;
    }
    if (err instanceof HttpError) {
      for (const [k, v] of Object.entries(err.headers)) res.set(k, v);
      if (err.status >= 500) log.warn('http_error', { code: err.code, status: err.status, rid });
      send(res, err.status, { error: { code: err.code, message: err.message, requestId: rid, ...(err.details !== undefined ? { details: err.details } : {}) } });
      return;
    }
    const bodyErr = err as { type?: string; status?: number } | null;
    if (bodyErr?.type === 'entity.too.large') {
      res.set('Connection', 'close');
      send(res, 413, { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Gönderilen veri çok büyük.', requestId: rid } });
      return;
    }
    if (bodyErr?.type === 'entity.parse.failed') {
      send(res, 400, { error: { code: 'INVALID_JSON', message: 'Gönderdiğin bilgiler okunamadı. Sayfayı yenileyip tekrar dener misin?', requestId: rid } });
      return;
    }
    log.error('unhandled_error', { err, rid, path: req.originalUrl?.split('?')[0] });
    send(res, 500, { error: { code: 'INTERNAL_ERROR', message: 'Beklenmeyen bir hata oluştu. Lütfen tekrar dene.', requestId: rid } });
  };
}

export const apiNotFound: Handler = (req) => {
  const msg = (req.originalUrl ?? '').startsWith('/api') ? 'Aradığın şeyi bulamadık.' : 'Bu sayfa ya da dosya bulunamadı.';
  throw req.method === 'GET' || req.method === 'HEAD' ? fail.notFound(msg) : new HttpError(404, 'NOT_FOUND', msg);
};

// ── İstek bağlamı + erişim günlüğü ─────────────────────────────────
export function requestContext(log: Logger): Handler {
  return (req, res, next) => {
    const incoming = req.get('x-request-id');
    req.vg = {
      requestId: incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : randomUUID(),
      startedAt: Date.now(),
      clientIp: (req.socket?.remoteAddress ?? '0.0.0.0').replace(/^::ffff:/, ''),
      country: '',
      user: null,
      session: null,
      season: null,
    };
    res.set('X-Request-Id', req.vg.requestId);
    const path = req.originalUrl.split('?')[0] ?? '';
    if (path.startsWith('/api/')) {
      res.on('finish', () => log.info('request', { method: req.method, path, status: res.statusCode, ms: Date.now() - req.vg.startedAt, rid: req.vg.requestId }));
    }
    next();
  };
}

// ── Güvenlik başlıkları ────────────────────────────────────────────
export function securityHeaders(config: AppConfig): Handler {
  return (req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('X-Frame-Options', 'DENY');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), usb=(), payment=()');
    if (config.isProd) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    if (req.originalUrl.startsWith('/api/')) {
      res.set('Cache-Control', 'no-store');
      res.set('Cross-Origin-Resource-Policy', 'same-origin');
    }
    next();
  };
}

// ── Gerçek istemci IP'si ───────────────────────────────────────────
export function clientIp(config: AppConfig): Handler {
  const lastForwarded = (req: Req) => {
    const parts = (req.get('x-forwarded-for') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    return parts[parts.length - 1];
  };
  return (req, _res, next) => {
    let ip = req.vg.clientIp;
    if (config.proxy.mode === 'edge') {
      const secret = req.get('x-edge-auth');
      const forwarded = req.get('x-client-ip');
      if (secret && forwarded && config.proxy.edgeSecret && safeEqual(secret, config.proxy.edgeSecret)) {
        ip = forwarded;
        const cc = (req.get('x-client-country') ?? '').toUpperCase();
        if (/^[A-Z]{2}$/.test(cc)) req.vg.country = cc;
      } else ip = lastForwarded(req) ?? ip;
    } else if (config.proxy.mode === 'render') {
      ip = lastForwarded(req) ?? ip;
    }
    req.vg.clientIp = ip.replace(/^::ffff:/, '').slice(0, 64);
    next();
  };
}

// ── Yalnızca kenardan erişim ──
// Üretimde (TRUST_PROXY=edge ve EDGE_SHARED_SECRET tanımlı) API'ye yalnızca Cloudflare kenarı
// üzerinden gelinebilir; böylece giriş kapısı (Turnstile) ve sezon takvimi atlanamaz. Render'ın
// sağlık yoklaması (/api/v1/health/*) doğrudan çalışmaya devam eder.
export function edgeOnly(config: AppConfig): Handler {
  const secret = config.proxy.mode === 'edge' ? config.proxy.edgeSecret : undefined;
  return (req, _res, next) => {
    if (!secret || !req.path.startsWith('/api/') || req.path.startsWith('/api/v1/health/')) return next();
    const given = req.get('x-edge-auth');
    if (given && safeEqual(given, secret)) return next();
    throw fail.forbidden('EDGE_REQUIRED', 'Bu adrese doğrudan erişilemez.');
  };
}

// ── CSRF'e karşı ilk katman: yalnızca kendi kökenimizden değiştirici istek ──
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);
export function originGuard(config: AppConfig): Handler {
  return (req, _res, next) => {
    if (SAFE.has(req.method ?? 'GET')) return next();
    const site = req.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') throw fail.forbidden('CROSS_SITE_REQUEST', 'Güvenliğin için bu işlemi durdurduk. Sayfayı yenileyip tekrar dener misin?');
    const origin = req.get('origin');
    if (origin && origin !== config.app.origin && !config.app.extraOrigins.includes(origin)) throw fail.forbidden('ORIGIN_NOT_ALLOWED', 'Güvenliğin için bu işlemi durdurduk. Sayfayı yenileyip tekrar dener misin?');
    next();
  };
}

// Gövdesi olan değiştirici istekler JSON olmalı (form tabanlı CSRF ve karışık içerik engellenir).
export const requireJson: Handler = (req, _res, next) => {
  if (SAFE.has(req.method ?? 'GET')) return next();
  const hasBody = req.headers['transfer-encoding'] !== undefined || (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0');
  if (hasBody && !(req.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Gönderdiğin bilgiler okunamadı. Sayfayı yenileyip tekrar dener misin?');
  }
  next();
};

// ── Bellek içi hız sınırlayıcı (tek instance) ──────────────────────
export class RateLimiter {
  private readonly buckets = new Map<string, { count: number; resetAt: number }>();
  private readonly clock: Clock;
  private readonly timer: NodeJS.Timeout;
  constructor(clock: Clock) {
    this.clock = clock;
    this.timer = setInterval(() => this.sweep(), 60_000);
    this.timer.unref();
  }
  hit(key: string, limit: number, windowMs: number) {
    const now = this.clock.now();
    let b = this.buckets.get(key);
    if (!b || b.resetAt <= now) {
      b = { count: 0, resetAt: now + windowMs };
      this.buckets.set(key, b);
    }
    b.count += 1;
    return { allowed: b.count <= limit, remaining: Math.max(0, limit - b.count), retryAfterSec: Math.ceil((b.resetAt - now) / 1000) };
  }
  reset(key: string) {
    this.buckets.delete(key);
  }
  sweep() {
    const now = this.clock.now();
    for (const [k, b] of this.buckets) if (b.resetAt <= now) this.buckets.delete(k);
  }
  stop() {
    clearInterval(this.timer);
  }
}

export function rateLimit(limiter: RateLimiter, name: string, limit: number, windowMs: number, key: (req: Req) => string = (req) => req.vg.clientIp): Handler {
  return (req, _res, next) => {
    const r = limiter.hit(`${name}:${key(req)}`, limit, windowMs);
    if (!r.allowed) throw fail.tooMany(r.retryAfterSec);
    next();
  };
}

export function readCookie(req: Req, name: string): string | undefined {
  const header = req.get('cookie');
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}
