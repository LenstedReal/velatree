import type { Deps } from '../../deps.ts';
import { fail, parse, rateLimit, send, type Req, type RouterLike } from '../../http/kit.ts';
import { DuplicateKeyError } from '../../db/types.ts';
import type { TreeDoc, UserDoc } from '../../db/models.ts';
import { newId, newSlug } from '../../lib/util.ts';
import { discoverQuerySchema, layoutSaveSchema, slugPattern, treeCreateSchema, treeUpdateSchema, uuidPattern } from '../../../../shared/schemas.ts';
import { DECORATION_KINDS, DELUXE_TREE_LIMIT, FREE_TREE_LIMIT, WALLET_RULES, catalogItem, type ItemKind } from '../../../../shared/catalog.ts';
import type { Access, TreeViewer } from '../../../../shared/types.ts';
import { currentSeason, enforce, mustUser, requirePhase, requireUser } from '../auth/guards.ts';
import { toTreeDetail, toTreeSummary } from '../present.ts';
import { canUse, getAccess } from '../billing/service.ts';
import { award } from '../wallet/service.ts';
import { characterInfo } from '../wallet/routes.ts';

const HOUR = 3_600_000;
const OWNER_FIELDS = { projection: { displayName: 1, avatar: 1, handle: 1 } } as const;

export async function areFriends(deps: Deps, a: string, b: string): Promise<boolean> {
  if (a === b) return true;
  const f = await deps.db.friendships.findOne({ _id: [a, b].sort().join(':') });
  return f?.status === 'accepted';
}

export async function canView(deps: Deps, tree: TreeDoc, viewer: UserDoc | null): Promise<boolean> {
  if (tree.privacy === 'public' || tree.privacy === 'unlisted') return true;
  if (!viewer) return false;
  if (viewer._id === tree.ownerId) return true;
  return tree.privacy === 'friends' && (await areFriends(deps, viewer._id, tree.ownerId));
}

export async function findTreeBySlug(deps: Deps, slug: string | undefined) {
  if (!slug || !slugPattern.test(slug)) return null;
  return deps.db.trees.findOne({ slug });
}

export async function findTreeById(deps: Deps, id: string | undefined) {
  if (!id || !uuidPattern.test(id)) return null;
  return deps.db.trees.findOne({ _id: id });
}

export function assertCatalog(id: string, kinds: ItemKind[], access: Access) {
  const item = catalogItem(id);
  if (!item || !kinds.includes(item.kind)) throw fail.badRequest('INVALID_CATALOG_ID', `Katalogda bulunmayan bir öğe seçildi (${id}).`);
  if (!canUse(item, access)) {
    const how = item.access === 'deluxe' ? 'Premium Deluxe' : item.access === 'snowflakes' ? `${item.snowflakeCost} kar tanesi` : 'satın alma ya da Premium Deluxe';
    throw fail.forbidden('PREMIUM_REQUIRED', `“${item.name}” özel bir öğe; kullanmak için ${how} gerekiyor.`, { itemId: item.id, access: item.access, sku: item.sku ?? null });
  }
  return item;
}

export function viewerInfo(deps: Deps, req: Req, tree: TreeDoc): TreeViewer {
  const viewer = req.vg.user;
  const isOwner = viewer?._id === tree.ownerId;
  if (isOwner) return { isOwner, canMessage: false, reason: null };
  const season = currentSeason(deps, req);
  let reason: string | null = null;
  if (season.phase !== 'open' || tree.seasonId !== season.id) reason = season.phase === 'reveal' ? 'Mektuplar açıldı; bu sezon yeni mesaj kabul edilmiyor.' : 'Bu ağaç geçmiş bir sezona ait.';
  else if (!tree.allowMessages) reason = 'Ağaç sahibi mesajları kapattı.';
  else if (!viewer) reason = 'Süs, mektup ve hediye bırakmak için giriş yap.';
  else if (viewer && !viewer.emailVerifiedAt) reason = 'Mesaj bırakmak için önce e-posta adresini doğrula.';
  return { isOwner, canMessage: !reason, reason };
}

async function withOwners(deps: Deps, trees: TreeDoc[]) {
  const ids = [...new Set(trees.map((t) => t.ownerId))];
  const owners = ids.length ? await deps.db.users.find({ _id: { $in: ids } }, OWNER_FIELDS) : [];
  const byId = new Map(owners.map((o) => [o._id, o]));
  return trees.map((t) => toTreeSummary(t, byId.get(t.ownerId) ?? null));
}

export function registerTreeRoutes(router: RouterLike, deps: Deps) {
  const { db, clock, limiter } = deps;

  router.get('/trees/mine', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const trees = await db.trees.find({ ownerId: user._id }, { sort: { createdAt: -1 }, limit: 60 });
    send(res, 200, { items: trees.map((t) => toTreeSummary(t)), seasonId: currentSeason(deps, req).id });
  });

  router.get('/trees/discover', rateLimit(limiter, 'discover', 120, HOUR / 6), async (req, res) => {
    const q = parse(discoverQuerySchema, req.query);
    const pageSize = 24;
    const season = currentSeason(deps, req);
    const trees = await db.trees.find(
      { privacy: 'public', seasonId: season.id },
      { sort: q.sort === 'popular' ? { 'stats.ornaments': -1, createdAt: -1 } : { createdAt: -1 }, skip: (q.page - 1) * pageSize, limit: pageSize },
    );
    send(res, 200, { items: await withOwners(deps, trees), page: q.page, pageSize, sort: q.sort });
  });

  router.get('/trees/top', rateLimit(limiter, 'top', 60, HOUR / 6), async (req, res) => {
    const season = currentSeason(deps, req);
    const trees = await db.trees.find({ privacy: 'public', seasonId: season.id, 'stats.ornaments': { $gt: 0 } }, { sort: { 'stats.ornaments': -1, 'stats.views': -1 }, limit: 100 });
    send(res, 200, { items: await withOwners(deps, trees), seasonId: season.id });
  });

  router.post('/trees', requireUser(), requirePhase('open'), rateLimit(limiter, 'tree-create', 20, HOUR, (req) => mustUser(req)._id), async (req, res) => {
    const user = mustUser(req);
    enforce(user, 'tree.create');
    const input = parse(treeCreateSchema, req.body);
    const season = currentSeason(deps, req);
    const now = clock.now();
    const access = await getAccess(deps, user._id, now);
    const limit = access.deluxe ? DELUXE_TREE_LIMIT : FREE_TREE_LIMIT;
    if ((await db.trees.count({ ownerId: user._id, seasonId: season.id })) >= limit) {
      throw fail.forbidden('TREE_LIMIT', access.deluxe ? `Bu sezon en fazla ${limit} ağaç oluşturabilirsin.` : `Ücretsiz planda sezon başına en fazla ${limit} ağaç oluşturabilirsin. Premium Deluxe ile ${DELUXE_TREE_LIMIT} ağaca çıkabilirsin.`);
    }
    if (input.privacy === 'public') enforce(user, 'tree.public');
    assertCatalog(input.modelId, ['tree'], access);
    assertCatalog(input.sceneId, ['scene'], access);
    assertCatalog(input.topperId, ['topper'], access);
    const date = new Date(now);
    const tree: TreeDoc = {
      _id: newId(),
      ownerId: user._id,
      slug: newSlug(),
      title: input.title,
      modelId: input.modelId,
      sceneId: input.sceneId,
      topperId: input.topperId,
      privacy: input.privacy,
      allowMessages: input.allowMessages,
      allowOrnaments: input.allowOrnaments,
      allowGuests: false, // misafir (hesapsız) mesaj yok; alan eski kayıtlarla uyum için duruyor
      seasonId: season.id,
      releaseAt: new Date(season.unlockAt),
      revision: 1,
      stats: { ornaments: 0, messages: 0, views: 0, gifts: 0 },
      createdAt: date,
      updatedAt: date,
    };
    for (let attempt = 0; ; attempt++) {
      try {
        await db.trees.insertOne(tree);
        break;
      } catch (e) {
        if (!(e instanceof DuplicateKeyError) || attempt >= 4) throw e;
        tree.slug = newSlug();
      }
    }
    await db.layouts.replaceOne({ _id: tree._id }, { _id: tree._id, items: [], revision: 1, updatedAt: date }, { upsert: true });
    await award(deps, user._id, 'first_tree', WALLET_RULES.firstTree, `first_tree:${season.id}`);
    send(res, 201, { tree: toTreeDetail(tree, user) });
  });

  router.get('/trees/:slug', async (req, res) => {
    const tree = await findTreeBySlug(deps, req.params.slug);
    const viewer = req.vg.user;
    if (!tree || !(await canView(deps, tree, viewer))) throw fail.notFound('Bu ağaç bulunamadı ya da gizli.');
    const isOwner = viewer?._id === tree.ownerId;
    if (!isOwner && limiter.hit(`view:${req.vg.clientIp}:${tree._id}`, 1, HOUR / 2).allowed) {
      await db.trees.updateOne({ _id: tree._id }, { $inc: { 'stats.views': 1 } });
    }
    const owner = await db.users.findOne({ _id: tree.ownerId }, OWNER_FIELDS);
    const layout = await db.layouts.findOne({ _id: tree._id });
    const character = await characterInfo(deps, tree.ownerId, tree.seasonId);
    send(res, 200, {
      tree: toTreeDetail(tree, owner),
      viewer: viewerInfo(deps, req, tree),
      layout: { revision: tree.revision, items: (layout?.items ?? []).filter((i) => isOwner || i.visible) },
      character: { name: character.name, stage: character.stage },
    });
  });

  router.patch('/trees/:id', requireUser(), requirePhase('open', 'reveal'), async (req, res) => {
    const user = mustUser(req);
    const tree = await findTreeById(deps, req.params.id);
    if (!tree || tree.ownerId !== user._id) throw fail.notFound('Ağaç bulunamadı.');
    const input = parse(treeUpdateSchema, req.body);
    const access = await getAccess(deps, user._id, clock.now());
    if (input.modelId) assertCatalog(input.modelId, ['tree'], access);
    if (input.sceneId) assertCatalog(input.sceneId, ['scene'], access);
    if (input.topperId) assertCatalog(input.topperId, ['topper'], access);
    if (input.privacy === 'public') enforce(user, 'tree.public');
    const { expectedRevision, allowGuests: _ignored, ...changes } = input;
    const updated = await db.trees.findOneAndUpdate({ _id: tree._id, ownerId: user._id, revision: expectedRevision }, { $set: { ...changes, updatedAt: clock.date() }, $inc: { revision: 1 } });
    if (!updated) throw fail.conflict('REVISION_CONFLICT', 'Ağaç başka bir sekmede değişti. Son hali yüklendi; tekrar dene.', { currentRevision: tree.revision });
    send(res, 200, { tree: toTreeDetail(updated, user) });
  });

  router.delete('/trees/:id', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const tree = await findTreeById(deps, req.params.id);
    if (!tree || tree.ownerId !== user._id) throw fail.notFound('Ağaç bulunamadı.');
    await db.decorations.deleteMany({ treeId: tree._id });
    await db.messages.deleteMany({ treeId: tree._id });
    await db.layouts.deleteOne({ _id: tree._id });
    await db.trees.deleteOne({ _id: tree._id, ownerId: user._id });
    send(res, 200, { deleted: true });
  });

  router.put('/trees/:id/layout', requireUser(), requirePhase('open', 'reveal'), rateLimit(limiter, 'layout-save', 600, HOUR, (req) => mustUser(req)._id), async (req, res) => {
    const user = mustUser(req);
    const tree = await findTreeById(deps, req.params.id);
    if (!tree || tree.ownerId !== user._id) throw fail.notFound('Ağaç bulunamadı.');
    const input = parse(layoutSaveSchema, req.body);
    const uids = new Set<string>();
    const access = await getAccess(deps, user._id, clock.now());
    for (const item of input.items) {
      if (uids.has(item.uid)) throw fail.badRequest('DUPLICATE_UID', 'Aynı süs kimliği iki kez gönderildi.');
      uids.add(item.uid);
      assertCatalog(item.catalogId, DECORATION_KINDS, access);
    }
    const now = clock.date();
    const updated = await db.trees.findOneAndUpdate({ _id: tree._id, ownerId: user._id, revision: input.expectedRevision }, { $inc: { revision: 1 }, $set: { updatedAt: now } });
    if (!updated) throw fail.conflict('REVISION_CONFLICT', 'Ağaç başka bir yerde kaydedildi. En güncel hali yükleyip tekrar dene.', { currentRevision: tree.revision });
    await db.layouts.replaceOne({ _id: tree._id }, { _id: tree._id, items: input.items, revision: updated.revision, updatedAt: now }, { upsert: true });
    send(res, 200, { revision: updated.revision, savedAt: now.toISOString(), count: input.items.length });
  });

  router.get('/trees/:slug/ornaments', async (req, res) => {
    const tree = await findTreeBySlug(deps, req.params.slug);
    if (!tree || !(await canView(deps, tree, req.vg.user))) throw fail.notFound('Bu ağaç bulunamadı ya da gizli.');
    const decorations = await db.decorations.find({ treeId: tree._id, status: 'visible' }, { sort: { createdAt: 1 }, limit: 1000 });
    const isOwner = req.vg.user?._id === tree.ownerId;
    send(res, 200, {
      items: decorations.map((d) => ({ id: d._id, catalogId: d.catalogId, kind: d.kind ?? 'ornament', transform: d.transform, senderName: d.senderName, createdAt: d.createdAt.toISOString(), ...(isOwner ? { messageId: d.messageId } : {}) })),
    });
  });
}
