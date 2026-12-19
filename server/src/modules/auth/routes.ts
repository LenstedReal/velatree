import type { Deps } from '../../deps.ts';
import { fail, HttpError, parse, rateLimit, readCookie, send, type Req, type Res, type RouterLike } from '../../http/kit.ts';
import { requireHuman } from '../../http/turnstile.ts';
import { DuplicateKeyError } from '../../db/types.ts';
import type { AuthTokenDoc, UserDoc } from '../../db/models.ts';
import { newId, randomToken, sha256 } from '../../lib/util.ts';
import {
  changePasswordSchema, forgotPasswordSchema, loginSchema, normalizeEmail, registerSchema, resetPasswordSchema, verifyEmailSchema,
} from '../../../../shared/schemas.ts';
import { AVATARS, DELUXE_TREE_LIMIT, FREE_TREE_LIMIT } from '../../../../shared/catalog.ts';
import type { SessionPayload } from '../../../../shared/types.ts';
import { cookieOptions, createSession, csrfIfSession, currentSeason, destroyCurrentSession, mustUser, requireUser } from './guards.ts';
import { toPublicUser, toSeasonInfo } from '../present.ts';
import { EMPTY_ACCESS, billingOpenFor, getAccess } from '../billing/service.ts';
import * as mails from '../../mail/templates.ts';
import type { MailMessage } from '../../mail/mailer.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
export const TERMS_VERSION = '2026-11';

export const brandOf = (deps: Deps) => ({ name: deps.config.app.name, baseUrl: deps.config.app.baseUrl, supportEmail: deps.config.app.supportEmail });

export async function safeSend(deps: Deps, message: MailMessage) {
  try {
    await deps.mailer.send(message);
  } catch (err) {
    deps.log.error('mail_failed', { err, tag: message.tag });
  }
}

async function issueToken(deps: Deps, user: UserDoc, kind: AuthTokenDoc['kind'], ttlMs: number): Promise<string> {
  await deps.db.authTokens.deleteMany({ userId: user._id, kind, usedAt: null });
  const token = randomToken(32);
  const now = deps.clock.now();
  await deps.db.authTokens.insertOne({ _id: sha256(token), kind, userId: user._id, email: user.normalizedEmail, createdAt: new Date(now), expiresAt: new Date(now + ttlMs), usedAt: null });
  return token;
}

async function consumeToken(deps: Deps, token: string, kind: AuthTokenDoc['kind']): Promise<AuthTokenDoc> {
  const now = deps.clock.date();
  const doc = await deps.db.authTokens.findOneAndUpdate({ _id: sha256(token), kind, usedAt: null, expiresAt: { $gt: now } }, { $set: { usedAt: now } });
  if (!doc) throw fail.badRequest('TOKEN_INVALID', 'Bu bağlantı geçersiz ya da süresi dolmuş. Yeni bir bağlantı iste.');
  return doc;
}

export async function sendVerification(deps: Deps, user: UserDoc) {
  const token = await issueToken(deps, user, 'verify_email', 48 * HOUR);
  await safeSend(deps, mails.verifyEmailMail(brandOf(deps), user.email, user.displayName, `${deps.config.app.baseUrl}/verify-email?token=${token}`));
}

// AEA (AB + İzlanda, Lihtenştayn, Norveç), Birleşik Krallık ve İsviçre: Google'ın reklam rızası kuralları burada geçerli.
const EEA_UK_CH = new Set(['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'IS', 'LI', 'NO', 'GB', 'CH']);
export const consentRegion = (country: string): 'eea' | 'other' => (EEA_UK_CH.has(country) ? 'eea' : 'other');

export async function sessionPayload(deps: Deps, req: Req): Promise<SessionPayload> {
  const { user, session } = req.vg;
  const now = deps.clock.now();
  const access = user ? await getAccess(deps, user._id, now) : EMPTY_ACCESS;
  return {
    user: user ? toPublicUser(user) : null,
    csrfToken: session?.csrfToken ?? null,
    access,
    season: toSeasonInfo(currentSeason(deps, req), deps.config.season.timezone),
    serverTime: now,
    limits: { trees: user ? (access.deluxe ? DELUXE_TREE_LIMIT : FREE_TREE_LIMIT) : 0 },
    features: { billing: billingOpenFor(deps, user), google: deps.config.google.enabled, push: true, consentRegion: consentRegion(req.vg.country) },
  };
}

// Türkçe karakterleri sadeleştirip benzersiz, okunabilir bir kullanıcı adı üretir: "elif.4821"
export function makeHandle(displayName: string): string {
  const map: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
  const base = displayName
    .toLocaleLowerCase('tr-TR')
    .split('')
    .map((c) => map[c] ?? c)
    .join('')
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 14) || 'agac';
  return `${base}.${String(Math.floor(1000 + Math.random() * 9000))}`;
}

export async function startSession(deps: Deps, req: Req, res: Res, user: UserDoc) {
  const previous = readCookie(req, deps.config.cookie.name);
  if (previous) await deps.db.sessions.deleteOne({ _id: sha256(previous) }); // oturum sabitlemeye karşı
  await createSession(deps, req, res, user._id);
  req.vg.user = user;
}

export function registerAuthRoutes(router: RouterLike, deps: Deps) {
  const { db, limiter, clock } = deps;

  router.get('/session', async (req, res) => send(res, 200, await sessionPayload(deps, req)));

  router.post('/auth/register', rateLimit(limiter, 'register', 10, HOUR), async (req, res) => {
    if (currentSeason(deps, req).phase === 'closed') throw fail.unavailable('SEASON_CLOSED', 'Ağaçlar şu an dinleniyor; yeni hesaplar 24 Kasım’da açılıyor.');
    const input = parse(registerSchema, req.body);
    await requireHuman(deps, input.turnstileToken, req.vg.clientIp);
    const now = clock.date();
    const user: UserDoc = {
      _id: newId(),
      email: input.email.trim(),
      normalizedEmail: normalizeEmail(input.email),
      handle: makeHandle(input.displayName),
      passwordHash: await deps.hasher.hash(input.password),
      displayName: input.displayName,
      avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)] ?? 'av_snow',
      emailVerifiedAt: null,
      accountStatus: 'active',
      role: 'user',
      settings: { emailNotifications: true, locale: 'tr' },
      billing: {},
      wallet: { balance: 0 },
      termsVersion: TERMS_VERSION,
      termsAcceptedAt: now,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
      passwordChangedAt: now,
    };
    for (let attempt = 0; ; attempt++) {
      try {
        await db.users.insertOne(user);
        break;
      } catch (e) {
        if (!(e instanceof DuplicateKeyError)) throw e;
        if (e.key.includes('handle') && attempt < 6) {
          user.handle = makeHandle(input.displayName);
          continue;
        }
        const existing = await db.users.findOne({ normalizedEmail: user.normalizedEmail });
        if (existing) void safeSend(deps, mails.accountExistsMail(brandOf(deps), existing.email));
        throw fail.conflict('EMAIL_UNAVAILABLE', 'Bu e-posta adresiyle yeni hesap açılamıyor. Hesabın varsa giriş yap ya da şifreni sıfırla.');
      }
    }
    await sendVerification(deps, user);
    await startSession(deps, req, res, user);
    send(res, 201, await sessionPayload(deps, req));
  });

  router.post('/auth/login', rateLimit(limiter, 'login', 30, 15 * MIN), async (req, res) => {
    const input = parse(loginSchema, req.body);
    await requireHuman(deps, input.turnstileToken, req.vg.clientIp);
    const key = normalizeEmail(input.email);
    const wait = deps.loginGuard.retryAfterSec(key);
    if (wait) throw fail.tooMany(wait, 'Çok fazla başarısız giriş denemesi yapıldı. Lütfen biraz sonra tekrar dene.');
    const user = await db.users.findOne({ normalizedEmail: key });
    let ok = false;
    if (user) ok = await deps.hasher.verify(user.passwordHash, input.password);
    else await deps.hasher.dummyVerify(input.password);
    if (!user || !ok) {
      deps.loginGuard.failure(key);
      throw new HttpError(401, 'INVALID_CREDENTIALS', 'E-posta adresi veya şifre hatalı.');
    }
    if (user.accountStatus !== 'active') throw fail.forbidden('ACCOUNT_SUSPENDED', 'Hesabın askıya alınmış. Destek ekibine yaz.');
    deps.loginGuard.success(key);
    const set: Record<string, unknown> = { lastLoginAt: clock.date() };
    if (deps.hasher.needsRehash(user.passwordHash)) set.passwordHash = await deps.hasher.hash(input.password);
    await db.users.updateOne({ _id: user._id }, { $set: set });
    await startSession(deps, req, res, user);
    send(res, 200, await sessionPayload(deps, req));
  });

  router.post('/auth/logout', csrfIfSession, async (req, res) => {
    await destroyCurrentSession(deps, req, res);
    send(res, 200, { ok: true });
  });

  router.post('/auth/logout-all', requireUser(), async (req, res) => {
    const user = mustUser(req);
    await db.sessions.deleteMany({ userId: user._id });
    await destroyCurrentSession(deps, req, res);
    send(res, 200, { ok: true });
  });

  router.post('/auth/verify-email', rateLimit(limiter, 'verify', 30, HOUR), csrfIfSession, async (req, res) => {
    const { token } = parse(verifyEmailSchema, req.body);
    const doc = await consumeToken(deps, token, 'verify_email');
    const user = await db.users.findOne({ _id: doc.userId });
    if (!user || user.normalizedEmail !== doc.email) throw fail.badRequest('TOKEN_INVALID', 'Bu bağlantı geçersiz ya da süresi dolmuş.');
    const now = clock.date();
    if (!user.emailVerifiedAt) await db.users.updateOne({ _id: user._id }, { $set: { emailVerifiedAt: now, updatedAt: now } });
    const current = req.vg.user;
    if (current && current._id === user._id) req.vg.user = { ...current, emailVerifiedAt: current.emailVerifiedAt ?? now };
    send(res, 200, { verified: true, session: await sessionPayload(deps, req) });
  });

  router.post('/auth/resend-verification', requireUser(), async (req, res) => {
    const user = mustUser(req);
    if (user.emailVerifiedAt) return send(res, 200, { alreadyVerified: true });
    const r = limiter.hit(`resend:${user._id}`, 3, HOUR);
    if (!r.allowed) throw fail.tooMany(r.retryAfterSec, 'Doğrulama e-postasını çok sık istedin. Biraz sonra tekrar dene.');
    await sendVerification(deps, user);
    send(res, 202, { sent: true });
  });

  router.post('/auth/forgot-password', rateLimit(limiter, 'forgot', 10, HOUR), async (req, res) => {
    const { email, turnstileToken } = parse(forgotPasswordSchema, req.body);
    await requireHuman(deps, turnstileToken, req.vg.clientIp);
    const key = normalizeEmail(email);
    if (limiter.hit(`forgot-email:${key}`, 3, HOUR).allowed) {
      // Yanıt süresi hesabın varlığını ele vermesin diye iş arka planda yürür.
      void (async () => {
        const user = await db.users.findOne({ normalizedEmail: key });
        if (!user || user.accountStatus !== 'active') return;
        const token = await issueToken(deps, user, 'reset_password', 30 * MIN);
        await safeSend(deps, mails.resetPasswordMail(brandOf(deps), user.email, `${deps.config.app.baseUrl}/reset-password?token=${token}`));
      })().catch((err) => deps.log.error('forgot_failed', { err }));
    }
    send(res, 202, { ok: true, message: 'Bu adrese kayıtlı bir hesap varsa şifre sıfırlama bağlantısı gönderildi.' });
  });

  router.post('/auth/reset-password', rateLimit(limiter, 'reset', 20, HOUR), async (req, res) => {
    const input = parse(resetPasswordSchema, req.body);
    const doc = await consumeToken(deps, input.token, 'reset_password');
    const user = await db.users.findOne({ _id: doc.userId });
    if (!user || user.normalizedEmail !== doc.email) throw fail.badRequest('TOKEN_INVALID', 'Bu bağlantı geçersiz ya da süresi dolmuş.');
    const now = clock.date();
    await db.users.updateOne(
      { _id: user._id },
      { $set: { passwordHash: await deps.hasher.hash(input.password), passwordChangedAt: now, updatedAt: now, ...(user.emailVerifiedAt ? {} : { emailVerifiedAt: now }) } },
    );
    await db.sessions.deleteMany({ userId: user._id });
    await db.authTokens.deleteMany({ userId: user._id, kind: 'reset_password' });
    deps.loginGuard.success(user.normalizedEmail);
    if (req.vg.user?._id === user._id) res.clearCookie(deps.config.cookie.name, cookieOptions(deps));
    await safeSend(deps, mails.passwordChangedMail(brandOf(deps), user.email));
    send(res, 200, { ok: true });
  });

  router.post('/auth/change-password', requireUser(), rateLimit(limiter, 'change-password', 10, HOUR, (req) => mustUser(req)._id), async (req, res) => {
    const user = mustUser(req);
    const input = parse(changePasswordSchema, req.body);
    if (!user.passwordHash) throw new HttpError(400, 'NO_PASSWORD', 'Hesabında henüz şifre yok. Giriş sayfasındaki “Şifremi unuttum” ile e-postana gelen bağlantıdan şifre belirleyebilirsin.');
    if (!(await deps.hasher.verify(user.passwordHash, input.currentPassword))) throw new HttpError(400, 'INVALID_PASSWORD', 'Mevcut şifren hatalı.');
    const now = clock.date();
    await db.users.updateOne({ _id: user._id }, { $set: { passwordHash: await deps.hasher.hash(input.newPassword), passwordChangedAt: now, updatedAt: now } });
    await db.sessions.deleteMany({ userId: user._id });
    await createSession(deps, req, res, user._id);
    await safeSend(deps, mails.passwordChangedMail(brandOf(deps), user.email));
    send(res, 200, await sessionPayload(deps, req));
  });

  router.get('/auth/sessions', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const list = await db.sessions.find({ userId: user._id }, { sort: { lastSeenAt: -1 }, limit: 50 });
    send(res, 200, {
      items: list.map((s) => ({
        id: s._id.slice(0, 24),
        current: s._id === req.vg.session?._id,
        userAgent: s.userAgent,
        ipPrefix: s.ipPrefix,
        createdAt: s.createdAt.toISOString(),
        lastSeenAt: s.lastSeenAt.toISOString(),
      })),
    });
  });

  router.delete('/auth/sessions/:id', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const id = req.params.id ?? '';
    if (!/^[0-9a-f]{24}$/.test(id)) throw fail.notFound('Bu cihazdan zaten çıkış yapılmış.');
    const target = (await db.sessions.find({ userId: user._id }, { limit: 100 })).find((s) => s._id.startsWith(id));
    if (!target) throw fail.notFound('Bu cihazdan zaten çıkış yapılmış.');
    await db.sessions.deleteOne({ _id: target._id, userId: user._id });
    if (target._id === req.vg.session?._id) res.clearCookie(deps.config.cookie.name, cookieOptions(deps));
    send(res, 200, { ok: true });
  });
}
