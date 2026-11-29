// Kullanıcıya tarayıcı bildirimi: kayıtlı tüm cihazlarına gönderir, geçersiz abonelikleri temizler.
// Bildirim gönderilemese de asıl işlem (mektup bırakma, 1 Ocak işi) asla bozulmaz.
import type { Deps } from '../deps.ts';
import { sendPush, type PushPayload } from './webpush.ts';

export const MAX_DEVICES = 10;

export async function notifyUser(deps: Deps, userId: string, payload: PushPayload, opts: { ttlSec?: number; urgency?: 'low' | 'normal' | 'high'; topic?: string } = {}): Promise<number> {
  const subs = await deps.db.pushSubscriptions.find({ userId }, { limit: MAX_DEVICES });
  let sent = 0;
  for (const s of subs) {
    try {
      const result = await sendPush(deps.fetch, deps.push, s, payload, { nowMs: deps.clock.now(), ...opts });
      if (result === 'ok') {
        sent++;
        await deps.db.pushSubscriptions.updateOne({ _id: s._id }, { $set: { lastSuccessAt: deps.clock.date(), failures: 0 } });
      } else if (result === 'gone' || s.failures >= 4) {
        await deps.db.pushSubscriptions.deleteOne({ _id: s._id });
      } else {
        await deps.db.pushSubscriptions.updateOne({ _id: s._id }, { $inc: { failures: 1 } });
      }
    } catch (err) {
      deps.log.warn('push_failed', { err, userId });
    }
  }
  return sent;
}

/** Yanıtı bekletmeden gönderir (mektup bırakan kişi beklemesin). */
export function notifyLater(deps: Deps, userId: string, payload: PushPayload, opts: Parameters<typeof notifyUser>[3] = {}) {
  void notifyUser(deps, userId, payload, opts).catch((err) => deps.log.warn('push_failed', { err, userId }));
}
