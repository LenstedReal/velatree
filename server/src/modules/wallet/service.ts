// Kar Tanesi cüzdanı: yalnızca KAZANILIR (parayla satılmaz). Her ödülün benzersiz bir
// referans anahtarı vardır; veritabanındaki benzersiz indeks aynı ödülün iki kez alınmasını engeller.
import type { Deps } from '../../deps.ts';
import { DuplicateKeyError } from '../../db/types.ts';
import type { WalletTxDoc } from '../../db/models.ts';
import { newId } from '../../lib/util.ts';

export function istanbulDay(now: number, offsetMinutes = 180): string {
  return new Date(now + offsetMinutes * 60_000).toISOString().slice(0, 10);
}

export function dayStart(now: number, offsetMinutes = 180): Date {
  const day = istanbulDay(now, offsetMinutes);
  return new Date(Date.parse(`${day}T00:00:00Z`) - offsetMinutes * 60_000);
}

export async function award(deps: Deps, userId: string, type: WalletTxDoc['type'], amount: number, referenceId: string): Promise<boolean> {
  try {
    await deps.db.walletTx.insertOne({ _id: newId(), userId, type, amount, referenceId, createdAt: deps.clock.date() });
  } catch (e) {
    if (e instanceof DuplicateKeyError) return false;
    throw e;
  }
  await deps.db.users.updateOne({ _id: userId }, { $inc: { 'wallet.balance': amount } });
  return true;
}

// Günlük üst sınırı olan ödüller (gönderilen/alınan mesaj).
export async function awardCapped(deps: Deps, userId: string, type: WalletTxDoc['type'], amount: number, referenceId: string, dailyCap: number) {
  const since = dayStart(deps.clock.now(), deps.config.season.rules.utcOffsetMinutes);
  const today = await deps.db.walletTx.count({ userId, type, createdAt: { $gte: since } });
  if (today >= dailyCap) return false;
  return award(deps, userId, type, amount, referenceId);
}

// Harcama: önce referans kaydı (yinelenen kilit açmayı engeller), sonra koşullu düşüm.
export async function spend(deps: Deps, userId: string, amount: number, referenceId: string): Promise<'ok' | 'duplicate' | 'insufficient'> {
  const txId = newId();
  try {
    await deps.db.walletTx.insertOne({ _id: txId, userId, type: 'unlock', amount: -amount, referenceId, createdAt: deps.clock.date() });
  } catch (e) {
    if (e instanceof DuplicateKeyError) return 'duplicate';
    throw e;
  }
  const ok = await deps.db.users.updateOne({ _id: userId, 'wallet.balance': { $gte: amount } }, { $inc: { 'wallet.balance': -amount } });
  if (!ok) {
    await deps.db.walletTx.deleteOne({ _id: txId });
    return 'insufficient';
  }
  return 'ok';
}
