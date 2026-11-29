// Arkadaşlık: istek, kabul/ret, kaldırma, liste, arkadaşların ağaçları.
import type { Deps } from '../../deps.ts';
import { fail, parse, rateLimit, send, type RouterLike } from '../../http/kit.ts';
import { DuplicateKeyError } from '../../db/types.ts';
import { friendRequestSchema, friendRespondSchema, uuidPattern } from '../../../../shared/schemas.ts';
import type { FriendItem } from '../../../../shared/types.ts';
import { currentSeason, enforce, mustUser, requirePhase, requireUser } from '../auth/guards.ts';

const HOUR = 3_600_000;
const pairId = (a: string, b: string) => [a, b].sort().join(':');

export function registerSocialRoutes(router: RouterLike, deps: Deps) {
  const { db, clock, limiter } = deps;

  router.get('/friends', requireUser(), async (req, res) => {
    const me = mustUser(req);
    const links = await db.friendships.find({ users: me._id }, { sort: { createdAt: -1 }, limit: 500 });
    const otherIds = links.map((l) => (l.users[0] === me._id ? l.users[1] : l.users[0]));
    const users = otherIds.length ? await db.users.find({ _id: { $in: otherIds } }, { projection: { displayName: 1, avatar: 1, handle: 1 } }) : [];
    const byId = new Map(users.map((u) => [u._id, u]));
    const season = currentSeason(deps, req);
    const acceptedIds = links.filter((l) => l.status === 'accepted').map((l) => (l.users[0] === me._id ? l.users[1] : l.users[0]));
    const trees = acceptedIds.length
      ? await db.trees.find({ ownerId: { $in: acceptedIds }, seasonId: season.id, privacy: { $in: ['public', 'unlisted', 'friends'] } }, { sort: { createdAt: -1 }, limit: 500 })
      : [];
    const items: FriendItem[] = links
      .map((l) => {
        const otherId = l.users[0] === me._id ? l.users[1] : l.users[0];
        const u = byId.get(otherId);
        if (!u) return null;
        return {
          id: otherId,
          user: { id: u._id, handle: u.handle, displayName: u.displayName, avatar: u.avatar },
          status: l.status,
          direction: l.status === 'accepted' ? 'mutual' : l.requesterId === me._id ? 'outgoing' : 'incoming',
          since: (l.respondedAt ?? l.createdAt).toISOString(),
          ...(l.status === 'accepted' ? { trees: trees.filter((t) => t.ownerId === otherId).map((t) => ({ slug: t.slug, title: t.title, sceneId: t.sceneId })) } : {}),
        } satisfies FriendItem;
      })
      .filter((x): x is FriendItem => x !== null);
    send(res, 200, { items, handle: me.handle });
  });

  router.post('/friends/requests', requireUser(), requirePhase('open', 'reveal'), rateLimit(limiter, 'friend-req', 30, HOUR, (req) => mustUser(req)._id), async (req, res) => {
    const me = mustUser(req);
    enforce(me, 'friends');
    const { handle } = parse(friendRequestSchema, req.body);
    const target = await db.users.findOne({ handle }, { projection: { displayName: 1, avatar: 1, handle: 1, accountStatus: 1 } });
    if (!target || target.accountStatus !== 'active') throw fail.notFound('Bu kullanıcı adıyla kimse bulunamadı.');
    if (target._id === me._id) throw fail.badRequest('SELF', 'Kendine arkadaşlık isteği gönderemezsin.');
    const id = pairId(me._id, target._id);
    const existing = await db.friendships.findOne({ _id: id });
    if (existing?.status === 'accepted') throw fail.conflict('ALREADY_FRIENDS', 'Zaten arkadaşsınız.');
    if (existing && existing.requesterId === me._id) throw fail.conflict('ALREADY_REQUESTED', 'İsteğin zaten gönderildi.');
    if (existing) {
      // Karşı taraf zaten istek göndermiş: kabul edilmiş sayılır.
      await db.friendships.updateOne({ _id: id }, { $set: { status: 'accepted', respondedAt: clock.date() } });
      return send(res, 200, { status: 'accepted', user: { handle: target.handle, displayName: target.displayName } });
    }
    try {
      await db.friendships.insertOne({ _id: id, users: [me._id, target._id].sort() as [string, string], requesterId: me._id, receiverId: target._id, status: 'pending', createdAt: clock.date(), respondedAt: null });
    } catch (e) {
      if (!(e instanceof DuplicateKeyError)) throw e;
    }
    send(res, 201, { status: 'pending', user: { handle: target.handle, displayName: target.displayName } });
  });

  router.post('/friends/:userId/respond', requireUser(), async (req, res) => {
    const me = mustUser(req);
    const other = req.params.userId ?? '';
    if (!uuidPattern.test(other)) throw fail.notFound('Bu arkadaşlık isteği artık yok.');
    const { accept } = parse(friendRespondSchema, req.body);
    const link = await db.friendships.findOne({ _id: pairId(me._id, other), status: 'pending', receiverId: me._id });
    if (!link) throw fail.notFound('Bu arkadaşlık isteği artık yok.');
    if (accept) await db.friendships.updateOne({ _id: link._id }, { $set: { status: 'accepted', respondedAt: clock.date() } });
    else await db.friendships.deleteOne({ _id: link._id });
    send(res, 200, { status: accept ? 'accepted' : 'declined' });
  });

  router.delete('/friends/:userId', requireUser(), async (req, res) => {
    const me = mustUser(req);
    const other = req.params.userId ?? '';
    const n = uuidPattern.test(other) ? await db.friendships.deleteOne({ _id: pairId(me._id, other) }) : 0;
    if (!n) throw fail.notFound('Arkadaşlık bulunamadı.');
    send(res, 200, { removed: true });
  });
}
