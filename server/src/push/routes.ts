// Tarayıcı bildirimi abonelikleri: cihaz başına abone ol / çık / deneme bildirimi.
import type { Deps } from '../deps.ts';
import { fail, parse, rateLimit, send, type RouterLike } from '../http/kit.ts';
import { sha256 } from '../lib/util.ts';
import { pushSubscribeSchema, pushUnsubscribeSchema } from '../../../shared/schemas.ts';
import { mustUser, requireUser } from '../modules/auth/guards.ts';
import { MAX_DEVICES, notifyUser } from './service.ts';
import { isPushEndpoint } from './webpush.ts';

const MIN = 60_000;
const HOUR = 60 * MIN;

export function registerPushRoutes(router: RouterLike, deps: Deps) {
  const { db, clock, limiter } = deps;

  // Tarayıcının abonelik için ihtiyaç duyduğu uygulama sunucusu anahtarı (gizli değil).
  router.get('/push/key', (_req, res) => send(res, 200, { publicKey: deps.push.publicKey }));

  router.post('/push/subscribe', requireUser(), rateLimit(limiter, 'push-sub', 30, HOUR, (req) => mustUser(req)._id), async (req, res) => {
    const user = mustUser(req);
    const input = parse(pushSubscribeSchema, req.body);
    if (!isPushEndpoint(input.endpoint)) throw fail.badRequest('PUSH_UNSUPPORTED', 'Bu tarayıcının bildirim servisi desteklenmiyor.');
    const id = sha256(input.endpoint);
    const now = clock.date();
    const existing = await db.pushSubscriptions.findOne({ _id: id });
    await db.pushSubscriptions.replaceOne(
      { _id: id },
      { _id: id, userId: user._id, endpoint: input.endpoint, p256dh: input.keys.p256dh, auth: input.keys.auth, userAgent: (req.get('user-agent') ?? '').slice(0, 180), createdAt: existing?.userId === user._id ? existing.createdAt : now, lastSuccessAt: existing?.lastSuccessAt ?? null, failures: 0 },
      { upsert: true },
    );
    // Hesap başına en fazla 10 cihaz: en eskiler düşer.
    const all = await db.pushSubscriptions.find({ userId: user._id }, { sort: { createdAt: -1 } });
    for (const old of all.slice(MAX_DEVICES)) await db.pushSubscriptions.deleteOne({ _id: old._id });
    send(res, 200, { ok: true });
  });

  router.post('/push/unsubscribe', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const input = parse(pushUnsubscribeSchema, req.body);
    await db.pushSubscriptions.deleteOne({ _id: sha256(input.endpoint), userId: user._id });
    send(res, 200, { ok: true });
  });

  router.post('/push/test', requireUser(), rateLimit(limiter, 'push-test', 5, 10 * MIN, (req) => mustUser(req)._id), async (req, res) => {
    const user = mustUser(req);
    const sent = await notifyUser(deps, user._id, { title: 'Bildirimler açık ✦', body: 'Ağacına yeni bir süs asıldığında ve 1 Ocak’ta mektupların açıldığında sana haber vereceğiz.', url: '/dashboard', tag: 'test' }, { ttlSec: 600 });
    if (!sent) throw fail.conflict('PUSH_NOT_DELIVERED', 'Deneme bildirimi bu cihaza ulaşmadı. Bildirimleri kapatıp yeniden açmayı dener misin?');
    send(res, 200, { sent });
  });
}
