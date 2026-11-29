// Notlar, mektuplar ve hediyeler. Misafir ya da üye bırakabilir; içerik AES-256-GCM ile
// mühürlenir ve sezon kilidi (1 Ocak 00:00 İstanbul) açılana kadar HİÇBİR yanıtta yer almaz.
// Saat yalnızca sunucudan okunur; tarayıcı saatini değiştirmek hiçbir şeyi açmaz.
import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { Deps } from '../../deps.ts';
import { fail, parse, rateLimit, send, type RouterLike } from '../../http/kit.ts';
import { hmac, newId } from '../../lib/util.ts';
import { messageCreateSchema, messageStatusSchema, pageQuerySchema, uuidPattern, type Transform } from '../../../../shared/schemas.ts';
import { MESSAGES_PER_PAGE, WALLET_RULES } from '../../../../shared/catalog.ts';
import { csrfIfSession, currentSeason, enforce, mustUser, requirePhase, requireUser } from '../auth/guards.ts';
import { toMessageItem } from '../present.ts';
import { EMPTY_ACCESS, getAccess } from '../billing/service.ts';
import { assertCatalog, canView, findTreeBySlug } from '../trees/routes.ts';
import { awardCapped } from '../wallet/service.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;
export const MAX_MESSAGES_PER_TREE = 1000;

const round = (n: number) => Math.round(n * 1000) / 1000;

// Konum gönderilmezse deterministik bir yer seçilir. Birimler 3D motorla aynıdır:
// ağaç yüksekliği ≈ 2.4, taban yarıçapı ≈ 0.95; hediyeler ağacın dibindeki halkaya konur.
export function autoPlace(seed: string, kind: 'ornament' | 'gift' = 'ornament'): Transform {
  const h = createHash('sha256').update(seed).digest();
  const u = (h.readUInt16BE(0) / 65535) * 0.9 + 0.05;
  const v = h.readUInt16BE(2) / 65535;
  const angle = v * Math.PI * 2;
  if (kind === 'gift') {
    const r = 1.05 + u * 0.4;
    return { position: { x: round(Math.cos(angle) * r), y: 0, z: round(Math.sin(angle) * r) }, rotation: { x: 0, y: round(-angle + u), z: 0 }, scale: round(0.85 + u * 0.3) };
  }
  const y = 0.35 + u * 1.55;
  const r = 0.95 * (1 - y / 2.45) + 0.04;
  // Yassı süslerin ön yüzü (+Z) dışarı baksın: yaw = π/2 − açı
  return { position: { x: round(Math.cos(angle) * r), y: round(y), z: round(Math.sin(angle) * r) }, rotation: { x: 0, y: round(Math.PI / 2 - angle), z: 0 }, scale: 1 };
}

async function verifyTurnstile(deps: Deps, token: string | undefined, ip: string) {
  if (!token) throw fail.badRequest('TURNSTILE_REQUIRED', 'Robot olmadığını doğrulaman gerekiyor.');
  const res = await deps
    .fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret: deps.config.turnstile.secret ?? '', response: token, remoteip: ip }),
      signal: AbortSignal.timeout(8000),
    })
    .catch(() => null);
  const json = (res ? await res.json().catch(() => null) : null) as { success?: boolean } | null;
  if (!json?.success) throw fail.forbidden('TURNSTILE_FAILED', 'Robot doğrulaması başarısız oldu. Lütfen tekrar dene.');
}

export function registerMessageRoutes(router: RouterLike, deps: Deps) {
  const { db, clock, limiter, config } = deps;

  router.post('/trees/:slug/messages', csrfIfSession, requirePhase('open'), rateLimit(limiter, 'msg-ip', 12, 10 * MIN), async (req, res) => {
    const input = parse(messageCreateSchema, req.body);
    const viewer = req.vg.user;
    const tree = await findTreeBySlug(deps, req.params.slug);
    if (!tree || !(await canView(deps, tree, viewer))) throw fail.notFound('Bu ağaç bulunamadı ya da gizli.');
    const season = currentSeason(deps, req);
    const now = clock.now();
    if (tree.seasonId !== season.id) throw fail.forbidden('TREE_ARCHIVED', 'Bu ağaç geçmiş bir sezona ait; yeni mesaj kabul etmiyor.');
    if (viewer?._id === tree.ownerId) throw fail.forbidden('OWN_TREE', 'Kendi ağacına mesaj bırakamazsın; bağlantını sevdiklerinle paylaş!');
    if (!tree.allowMessages) throw fail.forbidden('MESSAGES_CLOSED', 'Ağaç sahibi mesajları kapattı.');
    if (viewer) enforce(viewer, 'message.send');
    else if (!tree.allowGuests) throw fail.unauthenticated('Bu ağaca mesaj bırakmak için giriş yapmalısın.');
    if (!viewer && config.turnstile.secret) await verifyTurnstile(deps, input.turnstileToken, req.vg.clientIp);

    const fingerprint = hmac(config.secrets.session, `fp:${req.vg.clientIp}`);
    const perTree = limiter.hit(`msg-tree:${tree._id}:${viewer?._id ?? fingerprint}`, 5, HOUR);
    if (!perTree.allowed) throw fail.tooMany(perTree.retryAfterSec, 'Bu ağaca kısa sürede çok fazla mesaj bıraktın. Biraz sonra tekrar dene.');
    const keys = [`fp:${fingerprint}`, ...(viewer ? [`user:${viewer._id}`] : [])];
    if (await db.blocks.findOne({ ownerId: tree.ownerId, targetKey: { $in: keys } })) throw fail.forbidden('BLOCKED', 'Bu ağaca mesaj bırakamazsın.');
    if (tree.stats.messages >= MAX_MESSAGES_PER_TREE) throw fail.conflict('TREE_FULL', 'Bu ağaç bu sezon için doldu.');

    const access = viewer ? await getAccess(db, viewer._id, now) : EMPTY_ACCESS;
    const isGift = input.kind === 'gift';
    const item = isGift ? assertCatalog(input.giftId ?? '', ['gift'], access) : assertCatalog(input.ornament.catalogId, ['ornament'], access);
    const messageId = newId();
    const decorationId = newId();
    const senderName = input.anonymous ? null : viewer ? viewer.displayName : input.guestName?.trim() || 'Misafir';
    const transform = input.ornament.transform ?? autoPlace(messageId, isGift ? 'gift' : 'ornament');
    const createdAt = new Date(now);
    const unlockAt = new Date(season.unlockAt);

    await db.decorations.insertOne({ _id: decorationId, treeId: tree._id, ownerId: tree.ownerId, senderId: viewer?._id ?? null, messageId, senderName, catalogId: item.id, kind: isGift ? 'gift' : 'ornament', transform, status: 'visible', createdAt });
    await db.messages.insertOne({
      _id: messageId,
      treeId: tree._id,
      ownerId: tree.ownerId,
      senderId: viewer?._id ?? null,
      senderName,
      guest: !viewer,
      anonymous: input.anonymous,
      kind: input.kind,
      giftId: isGift ? item.id : null,
      sealedContent: deps.sealer.seal(input.content, messageId),
      ornamentId: item.id,
      decorationId,
      status: 'visible',
      seasonId: season.id,
      unlockAt,
      readAt: null,
      senderFingerprint: fingerprint,
      createdAt,
    });
    await db.trees.updateOne({ _id: tree._id }, { $inc: { 'stats.messages': 1, 'stats.ornaments': 1, ...(isGift ? { 'stats.gifts': 1 } : {}) } });
    if (viewer) await awardCapped(deps, viewer._id, 'message_sent', WALLET_RULES.messageSent, `sent:${messageId}`, WALLET_RULES.messageSentDailyCap);
    await awardCapped(deps, tree.ownerId, 'message_received', WALLET_RULES.messageReceived, `recv:${messageId}`, WALLET_RULES.messageReceivedDailyCap);
    send(res, 201, {
      id: messageId,
      unlockAt: unlockAt.toISOString(),
      ornament: { id: decorationId, catalogId: item.id, kind: isGift ? 'gift' : 'ornament', transform, senderName, createdAt: createdAt.toISOString() },
    });
  });

  router.get('/trees/:slug/messages', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const tree = await findTreeBySlug(deps, req.params.slug);
    if (!tree || tree.ownerId !== user._id) throw fail.notFound('Bu ağaç bulunamadı.');
    const { page } = parse(pageQuerySchema, req.query);
    const kind = z.enum(['note', 'letter', 'gift']).optional().parse(req.query.kind || undefined);
    const filter: Record<string, unknown> = { treeId: tree._id, ...(kind ? { kind } : {}) };
    const total = await db.messages.count(filter);
    const docs = await db.messages.find(filter, { sort: { createdAt: -1 }, skip: (page - 1) * MESSAGES_PER_PAGE, limit: MESSAGES_PER_PAGE, projection: { sealedContent: 0, senderFingerprint: 0 } });
    const now = clock.now();
    send(res, 200, { items: docs.map((m) => toMessageItem(m, now)), page, pageSize: MESSAGES_PER_PAGE, total, pages: Math.max(1, Math.ceil(total / MESSAGES_PER_PAGE)), unlockAt: tree.releaseAt.toISOString() });
  });

  router.get('/messages/sent', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const { page } = parse(pageQuerySchema, req.query);
    const filter = { senderId: user._id };
    const total = await db.messages.count(filter);
    const docs = await db.messages.find(filter, { sort: { createdAt: -1 }, skip: (page - 1) * 20, limit: 20, projection: { sealedContent: 0, senderFingerprint: 0 } });
    const treeIds = [...new Set(docs.map((d) => d.treeId))];
    const trees = treeIds.length ? await db.trees.find({ _id: { $in: treeIds } }, { projection: { slug: 1, title: 1, privacy: 1 } }) : [];
    const byId = new Map(trees.map((t) => [t._id, t]));
    send(res, 200, {
      items: docs.map((m) => {
        const t = byId.get(m.treeId);
        return { id: m._id, kind: m.kind, giftId: m.giftId ?? null, tree: t && t.privacy !== 'private' ? { slug: t.slug, title: t.title } : null, createdAt: m.createdAt.toISOString(), unlockAt: m.unlockAt.toISOString() };
      }),
      page,
      total,
      pages: Math.max(1, Math.ceil(total / 20)),
    });
  });

  router.get('/messages/:id', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const id = req.params.id ?? '';
    const message = uuidPattern.test(id) ? await db.messages.findOne({ _id: id }) : null;
    if (!message || message.ownerId !== user._id) throw fail.notFound('Mesaj bulunamadı.');
    const now = clock.now();
    if (now < message.unlockAt.getTime()) {
      throw fail.locked('Bu mektup mühürlü. Kilidi sezon gecesi açılacak.', { unlockAt: message.unlockAt.toISOString(), serverTime: now });
    }
    if (!message.readAt) await db.messages.updateOne({ _id: message._id }, { $set: { readAt: new Date(now) } });
    send(res, 200, { ...toMessageItem({ ...message, readAt: message.readAt ?? new Date(now) }, now), content: deps.sealer.open(message.sealedContent, message._id) });
  });

  router.patch('/messages/:id', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const id = req.params.id ?? '';
    const message = uuidPattern.test(id) ? await db.messages.findOne({ _id: id }, { projection: { sealedContent: 0 } }) : null;
    if (!message || message.ownerId !== user._id) throw fail.notFound('Mesaj bulunamadı.');
    const { status } = parse(messageStatusSchema, req.body);
    await db.messages.updateOne({ _id: message._id }, { $set: { status } });
    await db.decorations.updateOne({ _id: message.decorationId }, { $set: { status } });
    send(res, 200, { id: message._id, status });
  });

  router.delete('/messages/:id', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const id = req.params.id ?? '';
    const message = uuidPattern.test(id) ? await db.messages.findOne({ _id: id }, { projection: { sealedContent: 0 } }) : null;
    if (!message || message.ownerId !== user._id) throw fail.notFound('Mesaj bulunamadı.');
    await db.messages.deleteOne({ _id: message._id, ownerId: user._id });
    await db.decorations.deleteOne({ _id: message.decorationId });
    await db.trees.updateOne({ _id: message.treeId }, { $inc: { 'stats.messages': -1, 'stats.ornaments': -1, ...(message.kind === 'gift' ? { 'stats.gifts': -1 } : {}) } });
    send(res, 200, { deleted: true });
  });
}
