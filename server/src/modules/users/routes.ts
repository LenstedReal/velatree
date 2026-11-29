import type { Deps } from '../../deps.ts';
import { fail, HttpError, parse, rateLimit, send, type RouterLike } from '../../http/kit.ts';
import { DuplicateKeyError } from '../../db/types.ts';
import type { UserDoc } from '../../db/models.ts';
import { deleteAccountSchema, handleSchema, profileUpdateSchema } from '../../../../shared/schemas.ts';
import { AVATARS } from '../../../../shared/catalog.ts';
import { cookieOptions, currentSeason, mustUser, requireUser } from '../auth/guards.ts';
import { brandOf, safeSend, sessionPayload } from '../auth/routes.ts';
import { toMessageItem, toPublicUser, toTreeDetail } from '../present.ts';
import { accountDeletedMail } from '../../mail/templates.ts';
import { z } from 'zod';

const HOUR = 3_600_000;

export async function deleteUserData(deps: Deps, user: UserDoc) {
  const { db } = deps;
  const uid = user._id;
  const trees = await db.trees.find({ ownerId: uid }, { projection: { _id: 1 }, limit: 1000 });
  const treeIds = trees.map((t) => t._id);
  if (treeIds.length) {
    await db.decorations.deleteMany({ treeId: { $in: treeIds } });
    await db.messages.deleteMany({ treeId: { $in: treeIds } });
    await db.layouts.deleteMany({ _id: { $in: treeIds } });
    await db.trees.deleteMany({ ownerId: uid });
  }
  // Başkalarının ağaçlarına bırakılan mesajlar kimlikten ayrılır (alıcının hediyesi korunur).
  await db.messages.updateMany({ senderId: uid }, { $set: { senderId: null, senderName: null, anonymous: true } });
  await db.decorations.updateMany({ senderId: uid }, { $set: { senderId: null, senderName: null } });
  await db.friendships.deleteMany({ users: uid });
  await db.walletTx.deleteMany({ userId: uid });
  await db.sessions.deleteMany({ userId: uid });
  await db.pushSubscriptions.deleteMany({ userId: uid });
  await db.authTokens.deleteMany({ userId: uid });
  await db.entitlements.deleteMany({ userId: uid });
  await db.checkouts.deleteMany({ userId: uid });
  await db.blocks.deleteMany({ ownerId: uid });
  await db.reports.updateMany({ reporterId: uid }, { $set: { reporterId: null } });
  await db.users.deleteOne({ _id: uid });
}

// Noktalar ve alt çizgiler yok sayılarak karşılaştırılır (v.e.l.a.g.l.o.w da engellenir)
export const RESERVED_HANDLES = new Set(['velaglow', 'velaglowtree', 'velatree', 'vela', 'lenstedreal', 'piril', 'admin', 'administrator', 'yonetim', 'yonetici', 'destek', 'support', 'help', 'yardim', 'moderator', 'mod', 'sistem', 'system', 'root', 'resmi', 'official']);

export function registerUserRoutes(router: RouterLike, deps: Deps) {
  const { db, clock, limiter } = deps;

  router.patch('/users/me', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const input = parse(profileUpdateSchema.extend({ handle: handleSchema.optional() }).strict(), req.body);
    const set: Record<string, unknown> = { updatedAt: clock.date() };
    if (input.displayName) set.displayName = input.displayName;
    if (input.avatar) {
      if (!(AVATARS as readonly string[]).includes(input.avatar)) throw fail.badRequest('INVALID_AVATAR', 'Geçersiz avatar.');
      set.avatar = input.avatar;
    }
    if (input.handle && input.handle !== user.handle) {
      // Marka ve sistem adları taklit edilmesin: yalnızca yönetici hesabı alabilir
      if (RESERVED_HANDLES.has(input.handle.replace(/[._]/g, '')) && user.role !== 'admin') throw fail.conflict('HANDLE_RESERVED', 'Bu kullanıcı adı kullanılamaz; başka bir ad seç.');
      set.handle = input.handle;
    }
    if (input.settings?.emailNotifications !== undefined) set['settings.emailNotifications'] = input.settings.emailNotifications;
    if (input.settings?.locale) set['settings.locale'] = input.settings.locale;
    try {
      await db.users.updateOne({ _id: user._id }, { $set: set });
    } catch (e) {
      if (e instanceof DuplicateKeyError) throw fail.conflict('HANDLE_TAKEN', 'Bu kullanıcı adı alınmış.');
      throw e;
    }
    req.vg.user = await db.users.findOne({ _id: user._id });
    send(res, 200, await sessionPayload(deps, req));
  });

  router.get('/users/by-handle/:handle', async (req, res) => {
    const handle = z.string().regex(/^[a-z0-9_.]{3,20}$/).safeParse((req.params.handle ?? '').toLowerCase());
    if (!handle.success) throw fail.notFound('Kullanıcı bulunamadı.');
    const user = await db.users.findOne({ handle: handle.data }, { projection: { displayName: 1, avatar: 1, handle: 1, accountStatus: 1 } });
    if (!user || user.accountStatus !== 'active') throw fail.notFound('Kullanıcı bulunamadı.');
    const season = currentSeason(deps, req);
    const viewer = req.vg.user;
    let friendship: 'none' | 'self' | 'pending_outgoing' | 'pending_incoming' | 'friends' = 'none';
    if (viewer?._id === user._id) friendship = 'self';
    else if (viewer) {
      const f = await db.friendships.findOne({ _id: [viewer._id, user._id].sort().join(':') });
      if (f) friendship = f.status === 'accepted' ? 'friends' : f.requesterId === viewer._id ? 'pending_outgoing' : 'pending_incoming';
    }
    const visible = friendship === 'friends' || friendship === 'self' ? ['public', 'friends'] : ['public'];
    const trees = await db.trees.find({ ownerId: user._id, seasonId: season.id, privacy: { $in: visible } }, { sort: { createdAt: -1 }, limit: 20 });
    send(res, 200, {
      user: { id: user._id, handle: user.handle, displayName: user.displayName, avatar: user.avatar },
      friendship,
      trees: trees.map((t) => ({ slug: t.slug, title: t.title, sceneId: t.sceneId, modelId: t.modelId, stats: t.stats })),
    });
  });

  router.get('/users/me/export', requireUser(), rateLimit(limiter, 'export', 5, HOUR, (req) => mustUser(req)._id), async (req, res) => {
    const user = mustUser(req);
    const now = clock.now();
    const trees = await db.trees.find({ ownerId: user._id }, { limit: 200 });
    const treeIds = trees.map((t) => t._id);
    const layouts = treeIds.length ? await db.layouts.find({ _id: { $in: treeIds } }) : [];
    const received = treeIds.length ? await db.messages.find({ treeId: { $in: treeIds } }, { limit: 5000, sort: { createdAt: 1 } }) : [];
    const sent = await db.messages.find({ senderId: user._id }, { limit: 5000, sort: { createdAt: 1 } });
    const entitlements = await db.entitlements.find({ userId: user._id });
    const sessions = await db.sessions.find({ userId: user._id }, { limit: 50 });
    const friendships = await db.friendships.find({ users: user._id, status: 'accepted' }, { limit: 1000 });
    const wallet = await db.walletTx.find({ userId: user._id }, { sort: { createdAt: 1 }, limit: 5000 });
    res.set('Content-Disposition', `attachment; filename="velatree-verilerim-${new Date(now).toISOString().slice(0, 10)}.json"`);
    send(res, 200, {
      exportedAt: new Date(now).toISOString(),
      notice: 'Kilidi henüz açılmamış mesajların içeriği, sezon kilidi nedeniyle bu dosyada yer almaz.',
      user: { ...toPublicUser(user), termsVersion: user.termsVersion, termsAcceptedAt: user.termsAcceptedAt.toISOString(), lastLoginAt: user.lastLoginAt?.toISOString() ?? null },
      trees: trees.map((t) => ({ ...toTreeDetail(t, user), layout: layouts.find((l) => l._id === t._id)?.items ?? [] })),
      messagesReceived: received.map((m) => ({ ...toMessageItem(m, now), content: now >= m.unlockAt.getTime() ? deps.sealer.open(m.sealedContent, m._id) : null })),
      messagesSent: sent.map((m) => ({ id: m._id, treeId: m.treeId, kind: m.kind, anonymous: m.anonymous, createdAt: m.createdAt.toISOString() })),
      friends: friendships.map((f) => ({ userId: f.users.find((u) => u !== user._id), since: (f.respondedAt ?? f.createdAt).toISOString() })),
      wallet: wallet.map((w) => ({ amount: w.amount, type: w.type, createdAt: w.createdAt.toISOString() })),
      entitlements: entitlements.map((e) => ({ sku: e.sku, kind: e.kind, status: e.status, accessUntil: e.accessUntil?.toISOString() ?? null, createdAt: e.createdAt.toISOString() })),
      sessions: sessions.map((s) => ({ createdAt: s.createdAt.toISOString(), lastSeenAt: s.lastSeenAt.toISOString(), userAgent: s.userAgent, ipPrefix: s.ipPrefix })),
    });
  });

  router.delete('/users/me', requireUser(), rateLimit(limiter, 'delete-account', 5, HOUR, (req) => mustUser(req)._id), async (req, res) => {
    const user = mustUser(req);
    const input = parse(deleteAccountSchema, req.body);
    if (user.passwordHash) {
      if (!input.password) throw new HttpError(400, 'INVALID_PASSWORD', 'Onay için şifreni yaz.');
      if (!(await deps.hasher.verify(user.passwordHash, input.password))) throw new HttpError(400, 'INVALID_PASSWORD', 'Şifren hatalı.');
    }
    const renewing = await db.entitlements.findOne({ userId: user._id, kind: 'deluxe', status: 'active', renewing: true });
    if (renewing) {
      throw fail.conflict('SUBSCRIPTION_ACTIVE', 'Yenilenen bir Premium Deluxe aboneliğin var. Hesabını silmeden önce Ayarlar → Ödeme bölümünden aboneliğini iptal et; böylece tekrar ücret alınmaz.');
    }
    await deleteUserData(deps, user);
    res.clearCookie(deps.config.cookie.name, cookieOptions(deps));
    await safeSend(deps, accountDeletedMail(brandOf(deps), user.email));
    send(res, 200, { deleted: true });
  });
}
