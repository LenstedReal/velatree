// Google ile giriş — OpenID Connect yetkilendirme kodu akışı + PKCE. Yalnızca ad ve e-posta istenir (openid email profile).
// Akış: /auth/google/start → Google hesap seçimi → /auth/google/callback → oturum → uygulamaya dönüş.
// Kimlik belirteci Google'ın belirteç ucundan doğrudan (TLS ile) alındığı için imzası ayrıca doğrulanmaz (OIDC Core 3.1.3.7);
// yayıncı, hedef kitle, süre ve nonce yine de denetlenir. Hata olursa kullanıcı JSON değil, giriş sayfasında dostça bir mesaj görür.
import { createHash } from 'node:crypto';
import type { Deps } from '../../deps.ts';
import type { UserDoc } from '../../db/models.ts';
import { DuplicateKeyError } from '../../db/types.ts';
import { rateLimit, readCookie, type Req, type Res, type RouterLike } from '../../http/kit.ts';
import { hmac, newId, randomToken, safeEqual } from '../../lib/util.ts';
import { displayNameSchema, normalizeEmail } from '../../../../shared/schemas.ts';
import { AVATARS } from '../../../../shared/catalog.ts';
import { currentSeason } from './guards.ts';
import { makeHandle, startSession, TERMS_VERSION } from './routes.ts';

const MIN = 60_000;
const COOKIE = 'vgt_g';
const COOKIE_PATH = '/api/v1/auth/google';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

/** Giriş sayfasının anlayacağı kısa hata kodları (/login?google=…). */
export type GoogleProblem = 'iptal' | 'sure' | 'hata' | 'eposta' | 'kapali' | 'askida' | 'baska' | 'yok';

export interface GoogleClaims {
  sub: string;
  email: string;
  email_verified?: boolean | string;
  name?: string;
  given_name?: string;
  nonce?: string;
  aud?: string | string[];
  iss?: string;
  exp?: number;
}

const b64url = (buf: Buffer) => buf.toString('base64url');
const redirectUri = (deps: Deps) => `${deps.config.app.baseUrl}/api/v1/auth/google/callback`;
const signingKey = (deps: Deps) => `vela-google:v1:${deps.config.secrets.session}`;

function redirect(res: Res, location: string) {
  res.status(302);
  res.setHeader('Location', location);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}
const back = (res: Res, problem: GoogleProblem) => redirect(res, `/login?google=${problem}`);

/** Yalnızca uygulama içi yollar (açık yönlendirme yok). */
export function safeNext(raw: unknown): string {
  const v = typeof raw === 'string' ? raw : '';
  return /^\/(?!\/)(?!api\/)[A-Za-z0-9\-._~/?=&%]{0,200}$/.test(v) ? v : '';
}

/** Google'ın verdiği adı sitedeki görünen ad kurallarına uydurur; çocuklar için yalnızca ilk ad tercih edilir. */
export function displayNameFrom(claims: Pick<GoogleClaims, 'given_name' | 'name'>, email: string): string {
  const clean = (s: string) => s.normalize('NFC').replace(/[^\p{L}\p{N} ._'’-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 32).trim();
  for (const candidate of [claims.given_name ?? '', claims.name ?? '', email.split('@')[0] ?? '']) {
    const v = clean(candidate);
    if (displayNameSchema.safeParse(v).success) return v;
  }
  return 'Ağaç Sever';
}

interface PendingLogin { state: string; nonce: string; verifier: string; next: string }

function packState(deps: Deps, p: PendingLogin): string {
  const exp = deps.clock.now() + 10 * MIN;
  const body = [p.state, p.nonce, p.verifier, Buffer.from(p.next).toString('base64url'), String(exp)].join('.');
  return `${body}.${hmac(signingKey(deps), body)}`;
}

function unpackState(deps: Deps, raw: string | undefined): PendingLogin | null {
  if (!raw) return null;
  const parts = raw.split('.');
  if (parts.length !== 6) return null;
  const body = parts.slice(0, 5).join('.');
  if (!safeEqual(parts[5], hmac(signingKey(deps), body))) return null;
  if (!(Number(parts[4]) > deps.clock.now())) return null;
  return { state: parts[0], nonce: parts[1], verifier: parts[2], next: Buffer.from(parts[3], 'base64url').toString('utf8') };
}

function decodePayload(jwt: unknown): Record<string, unknown> | null {
  if (typeof jwt !== 'string') return null;
  const parts = jwt.split('.');
  if (parts.length !== 3) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}

/** Kodu belirteçle değiştirir ve kimlik belirtecinin içeriğini denetler. */
export async function exchangeCode(deps: Deps, code: string, verifier: string, nonce: string): Promise<GoogleClaims> {
  const g = deps.config.google;
  const res = await deps.fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams({ code, client_id: g.clientId ?? '', client_secret: g.clientSecret ?? '', redirect_uri: redirectUri(deps), grant_type: 'authorization_code', code_verifier: verifier }).toString(),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as { id_token?: string; error?: string };
  if (!res.ok) throw new Error(`google_token_${res.status}_${data.error ?? ''}`);
  const c = decodePayload(data.id_token);
  if (!c) throw new Error('google_id_token_missing');
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!ISSUERS.has(String(c.iss))) throw new Error('google_iss');
  if (!aud.includes(g.clientId)) throw new Error('google_aud');
  if (!(Number(c.exp) * 1000 > deps.clock.now() - MIN)) throw new Error('google_exp');
  if (typeof c.nonce !== 'string' || !safeEqual(c.nonce, nonce)) throw new Error('google_nonce');
  if (typeof c.sub !== 'string' || !c.sub || typeof c.email !== 'string') throw new Error('google_claims');
  return c as unknown as GoogleClaims;
}

export function registerGoogleRoutes(router: RouterLike, deps: Deps) {
  const { db, clock, limiter } = deps;
  const cookieBase = () => ({ httpOnly: true, secure: deps.config.cookie.secure, sameSite: 'lax' as const, path: COOKIE_PATH });

  router.get('/auth/google/start', rateLimit(limiter, 'google', 40, 15 * MIN), (req: Req, res: Res) => {
    const g = deps.config.google;
    if (!g.enabled || !g.clientId) return back(res, 'yok');
    const pending: PendingLogin = { state: randomToken(18), nonce: randomToken(18), verifier: randomToken(48), next: safeNext((req.query as Record<string, unknown> | undefined)?.next) };
    res.cookie(COOKIE, packState(deps, pending), { ...cookieBase(), maxAge: 10 * MIN });
    const url = new URL(AUTH_URL);
    url.search = new URLSearchParams({
      client_id: g.clientId,
      redirect_uri: redirectUri(deps),
      response_type: 'code',
      scope: 'openid email profile',
      state: pending.state,
      nonce: pending.nonce,
      code_challenge: b64url(createHash('sha256').update(pending.verifier).digest()),
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    redirect(res, url.toString());
  });

  router.get('/auth/google/callback', rateLimit(limiter, 'google', 40, 15 * MIN), async (req: Req, res: Res) => {
    const q = (req.query ?? {}) as Record<string, unknown>;
    const pending = unpackState(deps, readCookie(req, COOKIE));
    res.clearCookie(COOKIE, cookieBase());
    if (!deps.config.google.enabled) return back(res, 'yok');
    if (q.error) return back(res, q.error === 'access_denied' ? 'iptal' : 'hata');
    if (!pending || typeof q.state !== 'string' || !safeEqual(q.state, pending.state) || typeof q.code !== 'string' || !q.code) return back(res, 'sure');

    let claims: GoogleClaims;
    try {
      claims = await exchangeCode(deps, q.code, pending.verifier, pending.nonce);
    } catch (err) {
      deps.log.warn('google_login_failed', { reason: err instanceof Error ? err.message : 'unknown' });
      return back(res, 'hata');
    }
    if (claims.email_verified !== true && claims.email_verified !== 'true') return back(res, 'eposta');

    const now = clock.date();
    const email = claims.email.trim();
    const normalized = normalizeEmail(email);
    let created = false;
    let user = await db.users.findOne({ googleSub: claims.sub });
    if (!user) {
      const existing = await db.users.findOne({ normalizedEmail: normalized });
      if (existing) {
        if (existing.googleSub && existing.googleSub !== claims.sub) return back(res, 'baska');
        const set: Partial<UserDoc> = { googleSub: claims.sub, updatedAt: now };
        if (!existing.emailVerifiedAt) {
          // E-postanın sahibi olduğunu Google kanıtladı. Doğrulanmamış hesabı başkası açmış olabilir:
          // o şifre ve açık oturumlar geçersiz olur (hesap ele geçirmeye karşı).
          Object.assign(set, { emailVerifiedAt: now, passwordHash: '', passwordChangedAt: now });
          await db.sessions.deleteMany({ userId: existing._id });
        }
        await db.users.updateOne({ _id: existing._id }, { $set: set });
        user = { ...existing, ...set };
      } else {
        if (currentSeason(deps, req).phase === 'closed') return back(res, 'kapali');
        const fresh: UserDoc = {
          _id: newId(),
          email,
          normalizedEmail: normalized,
          handle: '',
          passwordHash: '',
          googleSub: claims.sub,
          displayName: displayNameFrom(claims, email),
          avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)] ?? 'av_snow',
          emailVerifiedAt: now,
          accountStatus: 'active',
          role: 'user',
          settings: { emailNotifications: true, locale: 'tr' },
          billing: {},
          wallet: { balance: 0 },
          termsVersion: TERMS_VERSION, // düğmenin altındaki onay metniyle kabul edildi
          termsAcceptedAt: now,
          createdAt: now,
          updatedAt: now,
          lastLoginAt: now,
          passwordChangedAt: now,
        };
        fresh.handle = makeHandle(fresh.displayName);
        for (let attempt = 0; ; attempt++) {
          try {
            await db.users.insertOne(fresh);
            user = fresh;
            created = true;
            break;
          } catch (e) {
            if (!(e instanceof DuplicateKeyError)) throw e;
            if (e.key.includes('handle') && attempt < 6) {
              fresh.handle = makeHandle(fresh.displayName);
              continue;
            }
            // Aynı anda iki sekmeden dönüş: diğeri hesabı az önce açtı.
            user = await db.users.findOne({ googleSub: claims.sub });
            if (!user) return back(res, 'hata');
            break;
          }
        }
      }
    }
    if (!user) return back(res, 'hata');
    if (user.accountStatus !== 'active') return back(res, 'askida');
    if (!created) await db.users.updateOne({ _id: user._id }, { $set: { lastLoginAt: now } });
    await startSession(deps, req, res, user);
    deps.log.info('google_login', { userId: user._id, created });
    redirect(res, pending.next || (created ? '/trees/new?welcome=1' : '/dashboard'));
  });
}
