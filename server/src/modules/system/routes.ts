import type { Deps } from '../../deps.ts';
import { fail, HttpError, send, type Handler, type RouterLike } from '../../http/kit.ts';
import { DuplicateKeyError } from '../../db/types.ts';
import { safeEqual } from '../../lib/util.ts';
import { seasonState } from '../../../../shared/season.ts';
import { toSeasonInfo } from '../present.ts';
import { brandOf } from '../auth/routes.ts';
import { unlockMail } from '../../mail/templates.ts';
import { MailSendError } from '../../mail/mailer.ts';
import { notifyUser } from '../../push/service.ts';

const startedAt = Date.now();
const VERSION = process.env.RENDER_GIT_COMMIT?.slice(0, 7) ?? process.env.APP_VERSION ?? 'dev';

export function registerSystemRoutes(router: RouterLike, deps: Deps) {
  // Canlılık: süreç ayakta mı (veritabanına bakmaz).
  router.get('/health/live', (_req, res) => send(res, 200, { status: 'ok' }));

  // Hazırlık: yükleme ekranı bunu yoklar; Render uyanınca ve DB bağlıyken 200 döner.
  router.get('/health/ready', async (_req, res) => {
    const dbUp = await Promise.race([deps.db.ping(), new Promise<boolean>((r) => setTimeout(() => r(false), 2500))]);
    send(res, dbUp ? 200 : 503, { status: dbUp ? 'ready' : 'degraded', db: dbUp ? 'up' : 'down', mail: deps.mailer.configured ? 'ok' : 'off', version: VERSION, uptimeSec: Math.round((Date.now() - startedAt) / 1000), serverTime: deps.clock.now() });
  });

  // Sezon durumu (Cloudflare kenarı da aynı hesabı yapar; Render'ı uyandırmadan cevap verir).
  router.get('/season', (_req, res) => send(res, 200, { ...toSeasonInfo(seasonState(deps.clock.now(), deps.config.season.rules), deps.config.season.timezone), serverTime: deps.clock.now() }));

  // Yalnızca geliştirme/test: gönderilen e-postaları görmek için (production'da kapalı).
  router.get('/dev/outbox', (_req, res) => {
    if (deps.config.isProd || !deps.mailer.outbox) throw fail.notFound();
    send(res, 200, { items: deps.mailer.outbox.slice(0, 20).map((m) => ({ to: m.to, subject: m.subject, tag: m.tag, links: [...m.text.matchAll(/https?:\/\/\S+/g)].map((x) => x[0]) })) });
  });
}

// 1 Ocak 00:00'da Cloudflare Cron (Worker) tarafından çağrılır: mektubu olan herkese "açıldı" e-postası.
// Sezon başına bir kez çalışır (iş kilidi), yarıda kalırsa kaldığı yerden devam eder. Gönderilemeyen
// e-postalar (ör. ücretsiz plan kotası doldu) işaretlenmez; cron'un sonraki çalışması onları yeniden dener.
export function notifyUnlockHandler(deps: Deps): Handler {
  return async (req, res) => {
    const secret = deps.config.internal.cronSecret;
    const auth = (req.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!secret || !auth || !safeEqual(auth, secret)) throw fail.notFound();
    const season = seasonState(deps.clock.now(), deps.config.season.rules);
    if (season.phase !== 'reveal') throw fail.conflict('NOT_REVEAL', 'Mektuplar henüz açılmadı.');
    const jobId = `notify-unlock:${season.id}`;
    const existing = await deps.db.jobs.findOne({ _id: jobId });
    if (existing?.status === 'done') return send(res, 200, { already: true, processed: existing.processed });
    if (!deps.mailer.configured) throw new HttpError(503, 'MAIL_NOT_CONFIGURED', 'E-posta servisi yapılandırılmadı; bildirimler gönderilmedi.');
    if (!existing) {
      try {
        await deps.db.jobs.insertOne({ _id: jobId, status: 'running', startedAt: deps.clock.date(), finishedAt: null, processed: 0 });
      } catch (e) {
        if (!(e instanceof DuplicateKeyError)) throw e;
      }
    }
    const trees = await deps.db.trees.find({ seasonId: season.id, 'stats.messages': { $gt: 0 } }, { sort: { createdAt: 1 }, limit: 20_000 });
    const counts = new Map<string, number>();
    for (const t of trees) counts.set(t.ownerId, (counts.get(t.ownerId) ?? 0) + t.stats.messages);
    let processed = 0;
    let failed = 0;
    let mailBlocked = false; // e-posta kotası dolduysa bu çalıştırmada başka e-posta denenmez (bildirimler sürer)
    // Her kullanıcı için iki ayrı işaret: tarayıcı bildirimi bir kez gider; e-posta gönderilemezse yalnızca
    // e-posta işareti silinir ve sonraki çalıştırmada (1–7 Ocak) yalnızca e-posta yeniden denenir.
    const claim = async (id: string) => {
      try {
        await deps.db.jobs.insertOne({ _id: id, status: 'done', startedAt: deps.clock.date(), finishedAt: deps.clock.date(), processed: 1 });
        return true;
      } catch (e) {
        if (e instanceof DuplicateKeyError) return false; // zaten yapıldı
        throw e;
      }
    };
    for (const [ownerId, count] of counts) {
      const user = await deps.db.users.findOne({ _id: ownerId });
      if (!user || user.accountStatus !== 'active') continue;
      if (await claim(`${jobId}:push:${ownerId}`)) {
        await notifyUser(deps, user._id, { title: 'Mektupların açıldı! ✦', body: count === 1 ? 'Ağacındaki mektup seni bekliyor.' : `Ağacındaki ${count} mektup ve hediye seni bekliyor.`, url: '/dashboard', tag: 'unlock' }, { urgency: 'high', ttlSec: 3 * 86_400 }).catch(() => 0);
      }
      if (!user.settings.emailNotifications) continue;
      const marker = `${jobId}:${ownerId}`;
      if (mailBlocked) { if (!(await deps.db.jobs.findOne({ _id: marker }))) failed++; continue; }
      if (!(await claim(marker))) continue; // bu kullanıcıya e-posta zaten gönderildi
      try {
        await deps.mailer.send(unlockMail(brandOf(deps), user.email, user.displayName, count, `${deps.config.app.baseUrl}/dashboard`));
        processed++;
      } catch (err) {
        deps.log.error('mail_failed', { err, tag: 'unlock' });
        await deps.db.jobs.deleteOne({ _id: marker }); // bir sonraki çalıştırmada yeniden denensin
        failed++;
        if (err instanceof MailSendError && err.quota) mailBlocked = true;
      }
    }
    await deps.db.jobs.updateOne({ _id: jobId }, { $set: { status: failed ? 'running' : 'done', finishedAt: deps.clock.date() }, $inc: { processed } });
    send(res, 200, { processed, owners: counts.size, ...(failed ? { pending: failed } : {}) });
  };
}
