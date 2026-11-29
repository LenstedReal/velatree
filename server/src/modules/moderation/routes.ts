import type { Deps } from '../../deps.ts';
import { fail, parse, rateLimit, send, type RouterLike } from '../../http/kit.ts';
import { DuplicateKeyError } from '../../db/types.ts';
import { hmac, newId } from '../../lib/util.ts';
import { adminReportSchema, adminSuspendSchema, blockSchema, reportSchema, uuidPattern } from '../../../../shared/schemas.ts';
import { csrfIfSession, mustUser, requireUser } from '../auth/guards.ts';
import { canView } from '../trees/routes.ts';

const HOUR = 3_600_000;

export function registerModerationRoutes(router: RouterLike, deps: Deps) {
  const { db, clock, limiter, config } = deps;

  router.post('/reports', csrfIfSession, rateLimit(limiter, 'report', 10, HOUR), async (req, res) => {
    const input = parse(reportSchema, req.body);
    const viewer = req.vg.user;
    if (input.targetType === 'message') {
      const m = uuidPattern.test(input.targetId) ? await db.messages.findOne({ _id: input.targetId }, { projection: { ownerId: 1 } }) : null;
      if (!m || m.ownerId !== viewer?._id) throw fail.notFound('Raporlanacak mesaj bulunamadı.');
    } else if (input.targetType === 'tree') {
      const t = uuidPattern.test(input.targetId) ? await db.trees.findOne({ _id: input.targetId }) : null;
      if (!t || !(await canView(deps, t, viewer))) throw fail.notFound('Raporlanacak ağaç bulunamadı.');
    } else {
      const u = uuidPattern.test(input.targetId) ? await db.users.findOne({ _id: input.targetId }, { projection: { _id: 1 } }) : null;
      if (!u) throw fail.notFound('Raporlanacak kullanıcı bulunamadı.');
    }
    const fingerprint = hmac(config.secrets.session, `fp:${req.vg.clientIp}`);
    const since = new Date(clock.now() - 24 * HOUR);
    const dup = await db.reports.findOne({ reporterFingerprint: fingerprint, targetId: input.targetId, createdAt: { $gt: since } });
    if (!dup) {
      await db.reports.insertOne({
        _id: newId(),
        reporterId: viewer?._id ?? null,
        reporterFingerprint: fingerprint,
        targetType: input.targetType,
        targetId: input.targetId,
        reason: input.reason,
        note: input.note ?? null,
        status: 'open',
        createdAt: clock.date(),
      });
      deps.log.warn('report_created', { targetType: input.targetType, reason: input.reason });
    }
    send(res, 202, { received: true, message: 'Bildirimin alındı. Topluluk kurallarına göre incelenecek.' });
  });

  router.get('/blocks', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const items = await db.blocks.find({ ownerId: user._id }, { sort: { createdAt: -1 }, limit: 200 });
    send(res, 200, { items: items.map((b) => ({ id: b._id, label: b.label, createdAt: b.createdAt.toISOString() })) });
  });

  router.post('/blocks', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const { messageId } = parse(blockSchema, req.body);
    const message = await db.messages.findOne({ _id: messageId }, { projection: { ownerId: 1, senderId: 1, senderName: 1, senderFingerprint: 1, anonymous: 1 } });
    if (!message || message.ownerId !== user._id) throw fail.notFound('Mesaj bulunamadı.');
    const targetKey = message.senderId ? `user:${message.senderId}` : `fp:${message.senderFingerprint}`;
    const label = message.anonymous || !message.senderName ? 'Anonim gönderen' : message.senderName;
    try {
      await db.blocks.insertOne({ _id: newId(), ownerId: user._id, targetKey, label, createdAt: clock.date() });
    } catch (e) {
      if (!(e instanceof DuplicateKeyError)) throw e;
    }
    send(res, 201, { blocked: true, label });
  });

  router.delete('/blocks/:id', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const removed = uuidPattern.test(req.params.id ?? '') ? await db.blocks.deleteOne({ _id: req.params.id, ownerId: user._id }) : 0;
    if (!removed) throw fail.notFound('Engel bulunamadı.');
    send(res, 200, { removed: true });
  });

  // ── Yönetici: rapor kuyruğu ───────────────────────────────────────
  router.get('/admin/reports', requireUser({ admin: true }), async (req, res) => {
    const status = req.query.status === 'reviewed' || req.query.status === 'dismissed' ? req.query.status : 'open';
    const items = await db.reports.find({ status }, { sort: { createdAt: -1 }, limit: 100 });
    const now = clock.now();
    const enriched = await Promise.all(
      items.map(async (r) => {
        let preview: string | null = null;
        if (r.targetType === 'message') {
          const m = await db.messages.findOne({ _id: r.targetId });
          // Yalnızca kilidi açılmış ve sahibinin raporladığı mesajın içeriği incelenebilir.
          if (m && now >= m.unlockAt.getTime()) preview = deps.sealer.open(m.sealedContent, m._id).slice(0, 500);
        }
        return { id: r._id, targetType: r.targetType, targetId: r.targetId, reason: r.reason, note: r.note, status: r.status, createdAt: r.createdAt.toISOString(), preview };
      }),
    );
    send(res, 200, { items: enriched });
  });

  router.patch('/admin/reports/:id', requireUser({ admin: true }), async (req, res) => {
    const { status } = parse(adminReportSchema, req.body);
    const n = uuidPattern.test(req.params.id ?? '') ? await db.reports.updateOne({ _id: req.params.id }, { $set: { status } }) : 0;
    if (!n) throw fail.notFound('Rapor bulunamadı.');
    send(res, 200, { id: req.params.id, status });
  });

  router.post('/admin/users/:id/suspend', requireUser({ admin: true }), async (req, res) => {
    const { suspended } = parse(adminSuspendSchema, req.body);
    const id = req.params.id ?? '';
    if (!uuidPattern.test(id) || id === mustUser(req)._id) throw fail.badRequest('INVALID_TARGET', 'Geçersiz kullanıcı.');
    const n = await db.users.updateOne({ _id: id }, { $set: { accountStatus: suspended ? 'suspended' : 'active' } });
    if (!n) throw fail.notFound('Kullanıcı bulunamadı.');
    if (suspended) await db.sessions.deleteMany({ userId: id });
    send(res, 200, { id, suspended });
  });
}
