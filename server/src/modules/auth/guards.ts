// Oturum, yetki, CSRF, merkezi yetenek politikası, sezon kapısı ve kaba kuvvet koruması (Express ara katmanları).
import type { Deps } from '../../deps.ts';
import { fail, HttpError, readCookie, type CookieOptions, type Handler, type Req, type Res } from '../../http/kit.ts';
import type { SessionDoc, UserDoc } from '../../db/models.ts';
import { anonymizeIp, randomToken, safeEqual, sha256, type Clock } from '../../lib/util.ts';
import { allowedWhenClosed, seasonState, type SeasonPhase, type SeasonState } from '../../../../shared/season.ts';

export function mustUser(req: Req): UserDoc {
  if (!req.vg.user) throw fail.unauthenticated();
  return req.vg.user;
}

export const cookieOptions = (deps: Deps): CookieOptions => ({ httpOnly: true, secure: deps.config.cookie.secure, sameSite: 'lax', path: '/' });

export async function createSession(deps: Deps, req: Req, res: Res, userId: string): Promise<SessionDoc> {
  const { config, clock, db } = deps;
  const sid = randomToken(32);
  const now = clock.now();
  const doc: SessionDoc = {
    _id: sha256(sid),
    userId,
    csrfToken: randomToken(24),
    createdAt: new Date(now),
    lastSeenAt: new Date(now),
    expiresAt: new Date(now + config.session.idleMs),
    absoluteExpiresAt: new Date(now + config.session.absoluteMs),
    userAgent: (req.get('user-agent') ?? '').slice(0, 180),
    ipPrefix: anonymizeIp(req.vg.clientIp),
  };
  await db.sessions.insertOne(doc);
  res.cookie(config.cookie.name, sid, { ...cookieOptions(deps), maxAge: config.session.absoluteMs });
  req.vg.session = doc;
  return doc;
}

export async function destroyCurrentSession(deps: Deps, req: Req, res: Res) {
  const sid = readCookie(req, deps.config.cookie.name);
  if (sid) await deps.db.sessions.deleteOne({ _id: sha256(sid) });
  res.clearCookie(deps.config.cookie.name, cookieOptions(deps));
  req.vg.session = null;
  req.vg.user = null;
}

export function loadSession(deps: Deps): Handler {
  return async (req, res, next) => {
    const sid = readCookie(req, deps.config.cookie.name);
    if (sid && sid.length >= 32 && sid.length <= 64) {
      const now = deps.clock.now();
      const session = await deps.db.sessions.findOne({ _id: sha256(sid) });
      const valid = Boolean(session && session.expiresAt.getTime() > now && session.absoluteExpiresAt.getTime() > now);
      const user = valid && session ? await deps.db.users.findOne({ _id: session.userId }) : null;
      if (session && valid && user && user.accountStatus === 'active') {
        if (now - session.lastSeenAt.getTime() > deps.config.session.touchEveryMs) {
          const expiresAt = new Date(Math.min(now + deps.config.session.idleMs, session.absoluteExpiresAt.getTime()));
          await deps.db.sessions.updateOne({ _id: session._id }, { $set: { lastSeenAt: new Date(now), expiresAt } });
          session.lastSeenAt = new Date(now);
          session.expiresAt = expiresAt;
        }
        req.vg.session = session;
        req.vg.user = user;
      } else {
        if (session) await deps.db.sessions.deleteOne({ _id: session._id });
        res.clearCookie(deps.config.cookie.name, cookieOptions(deps));
      }
    }
    next();
  };
}

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

function assertCsrf(req: Req, session: SessionDoc) {
  const token = req.get('x-csrf-token');
  if (!token || !safeEqual(token, session.csrfToken)) throw fail.forbidden('CSRF_INVALID', 'Oturum doğrulaması başarısız. Sayfayı yenileyip tekrar dene.');
}

export function requireUser(options: { verified?: boolean; admin?: boolean } = {}): Handler {
  return (req, _res, next) => {
    const { user, session } = req.vg;
    if (!user || !session) throw fail.unauthenticated();
    if (!SAFE.has(req.method ?? 'GET')) assertCsrf(req, session);
    if (options.verified && !user.emailVerifiedAt) throw fail.forbidden('EMAIL_NOT_VERIFIED', 'Bu özelliği kullanmak için önce e-posta adresini doğrula.');
    if (options.admin && user.role !== 'admin') throw fail.notFound();
    next();
  };
}

// Misafirlerin de kullanabildiği değiştirici uçlar: oturum varsa CSRF zorunlu.
export const csrfIfSession: Handler = (req, _res, next) => {
  if (req.vg.session && !SAFE.has(req.method ?? 'GET')) assertCsrf(req, req.vg.session);
  next();
};

// ── Merkezi yetenek politikası ─────────────────────────────────────
export type Capability = 'tree.create' | 'tree.public' | 'message.send' | 'billing.checkout' | 'friends';

export function enforce(user: UserDoc | null, capability: Capability) {
  if (!user) throw fail.unauthenticated();
  if (user.accountStatus !== 'active') throw fail.forbidden('ACCOUNT_SUSPENDED', 'Hesabın askıya alınmış.');
  if (capability === 'tree.create') return;
  if (!user.emailVerifiedAt) {
    const what: Record<Capability, string> = {
      'tree.create': '',
      'tree.public': 'Ağacını herkese açmak',
      'message.send': 'Mesaj ve hediye bırakmak',
      'billing.checkout': 'Premium satın almak',
      friends: 'Arkadaş eklemek',
    };
    throw new HttpError(403, 'EMAIL_NOT_VERIFIED', `${what[capability]} için önce e-posta adresini doğrula.`);
  }
}

// ── Sezon kapısı ───────────────────────────────────────────────────
// Kapalı dönemde (1 Şubat – 23 Kasım) yalnızca hesap yönetimi ve sistem uçları çalışır.

export const currentSeason = (deps: Deps, req?: Req): SeasonState => req?.vg.season ?? seasonState(deps.clock.now(), deps.config.season.rules);

export function seasonGate(deps: Deps): Handler {
  return (req, _res, next) => {
    const season = seasonState(deps.clock.now(), deps.config.season.rules);
    req.vg.season = season;
    if (season.phase === 'closed') {
      const path = req.originalUrl.split('?')[0] ?? '';
      const method = req.method === 'HEAD' ? 'GET' : req.method ?? 'GET';
      if (!allowedWhenClosed(method, path)) {
        throw fail.unavailable('SEASON_CLOSED', 'Sezon kapalı. Ağaçlar her yıl 24 Kasım’da yeniden yanıyor.', { nextOpensAt: new Date(season.nextOpensAt).toISOString() });
      }
    }
    next();
  };
}

const PHASE_MESSAGE: Record<SeasonPhase, string> = {
  open: 'Sezon açık.',
  reveal: 'Mektuplar açıldı; bu sezon yeni ağaç, mesaj ve hediye kabul edilmiyor.',
  closed: 'Sezon kapalı. Ağaçlar 24 Kasım’da yeniden yanıyor.',
};

export function requirePhase(...phases: SeasonPhase[]): Handler {
  return (req, _res, next) => {
    const phase = req.vg.season?.phase ?? 'closed';
    if (!phases.includes(phase)) throw fail.forbidden(phase === 'reveal' ? 'SEASON_REVEAL' : 'SEASON_CLOSED', PHASE_MESSAGE[phase]);
    next();
  };
}

// ── Hesap bazlı kaba kuvvet koruması ───────────────────────────────
export class LoginGuard {
  private readonly attempts = new Map<string, { failures: number; windowStart: number; lockedUntil: number }>();
  private readonly clock: Clock;
  private readonly maxFailures: number;
  private readonly windowMs: number;
  private readonly lockMs: number;

  constructor(clock: Clock, maxFailures = 5, windowMs = 15 * 60_000, lockMs = 15 * 60_000) {
    this.clock = clock;
    this.maxFailures = maxFailures;
    this.windowMs = windowMs;
    this.lockMs = lockMs;
  }

  retryAfterSec(key: string): number {
    const entry = this.attempts.get(key);
    const now = this.clock.now();
    if (!entry || entry.lockedUntil <= now) return 0;
    return Math.ceil((entry.lockedUntil - now) / 1000);
  }

  failure(key: string) {
    const now = this.clock.now();
    const entry = this.attempts.get(key);
    if (!entry || now - entry.windowStart > this.windowMs) {
      this.attempts.set(key, { failures: 1, windowStart: now, lockedUntil: 0 });
      return;
    }
    entry.failures += 1;
    if (entry.failures >= this.maxFailures) entry.lockedUntil = now + this.lockMs;
    if (this.attempts.size > 50_000) this.attempts.clear();
  }

  success(key: string) {
    this.attempts.delete(key);
  }
}
