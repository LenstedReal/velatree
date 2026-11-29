// Kar Tanesi cüzdanı + sezon karakteri Pırıl.
import type { Deps } from '../../deps.ts';
import { fail, parse, send, type RouterLike } from '../../http/kit.ts';
import { characterClaimSchema, walletUnlockSchema } from '../../../../shared/schemas.ts';
import { CHARACTER, WALLET_RULES, catalogItem } from '../../../../shared/catalog.ts';
import type { CharacterInfo, WalletInfo } from '../../../../shared/types.ts';
import { currentSeason, mustUser, requirePhase, requireUser } from '../auth/guards.ts';
import { getAccess } from '../billing/service.ts';
import { award, istanbulDay, spend } from './service.ts';

export async function characterInfo(deps: Deps, userId: string, seasonId: string): Promise<CharacterInfo> {
  const trees = await deps.db.trees.find({ ownerId: userId, seasonId }, { projection: { _id: 1 }, limit: 100 });
  const progress = trees.length ? await deps.db.messages.count({ treeId: { $in: trees.map((t) => t._id) } }) : 0;
  const claimed = await deps.db.walletTx.find({ userId, type: 'character', referenceId: { $in: CHARACTER.stages.map((s) => `character:${seasonId}:${s.stage}`) } });
  const claimedSet = new Set(claimed.map((c) => c.referenceId));
  let stage = 0;
  for (const s of CHARACTER.stages) if (progress >= s.at) stage = s.stage;
  const next = CHARACTER.stages.find((s) => s.at > progress);
  return {
    name: CHARACTER.name,
    stage,
    progress,
    nextAt: next?.at ?? null,
    rewards: CHARACTER.stages.filter((s) => s.reward > 0).map((s) => ({ stage: s.stage, amount: s.reward, reached: progress >= s.at, claimed: claimedSet.has(`character:${seasonId}:${s.stage}`) })),
  };
}

export function registerWalletRoutes(router: RouterLike, deps: Deps) {
  const { db, clock } = deps;

  router.get('/wallet', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const today = istanbulDay(clock.now(), deps.config.season.rules.utcOffsetMinutes);
    const tx = await db.walletTx.find({ userId: user._id }, { sort: { createdAt: -1 }, limit: 30 });
    const daily = await db.walletTx.findOne({ userId: user._id, referenceId: `daily:${today}` });
    const fresh = await db.users.findOne({ _id: user._id }, { projection: { wallet: 1 } });
    const info: WalletInfo = { balance: fresh?.wallet?.balance ?? 0, dailyClaimed: Boolean(daily), transactions: tx.map((t) => ({ amount: t.amount, type: t.type, createdAt: t.createdAt.toISOString() })) };
    send(res, 200, info);
  });

  router.post('/wallet/daily', requireUser(), requirePhase('open', 'reveal'), async (req, res) => {
    const user = mustUser(req);
    const today = istanbulDay(clock.now(), deps.config.season.rules.utcOffsetMinutes);
    const ok = await award(deps, user._id, 'daily', WALLET_RULES.daily, `daily:${today}`);
    if (!ok) throw fail.conflict('ALREADY_CLAIMED', 'Bugünün kar tanelerini zaten aldın. Yarın yine gel!');
    const fresh = await db.users.findOne({ _id: user._id }, { projection: { wallet: 1 } });
    send(res, 200, { awarded: WALLET_RULES.daily, balance: fresh?.wallet?.balance ?? 0 });
  });

  router.post('/wallet/unlock', requireUser(), requirePhase('open', 'reveal'), async (req, res) => {
    const user = mustUser(req);
    const { itemId } = parse(walletUnlockSchema, req.body);
    const item = catalogItem(itemId);
    if (!item || item.access !== 'snowflakes' || !item.sku || !item.snowflakeCost) throw fail.badRequest('NOT_EARNABLE', 'Bu öğe kar tanesiyle açılmıyor.');
    const access = await getAccess(deps, user._id, clock.now());
    if (access.deluxe || access.items.includes(item.sku)) throw fail.conflict('ALREADY_OWNED', 'Bu öğe zaten sende.');
    const result = await spend(deps, user._id, item.snowflakeCost, `unlock:${item.id}`);
    if (result === 'duplicate') throw fail.conflict('ALREADY_OWNED', 'Bu öğe zaten sende.');
    if (result === 'insufficient') throw fail.forbidden('INSUFFICIENT_SNOWFLAKES', `Bu öğe için ${item.snowflakeCost} kar tanesi gerekiyor.`);
    const now = clock.date();
    await db.entitlements.replaceOne(
      { _id: `${user._id}:${item.sku}` },
      { _id: `${user._id}:${item.sku}`, userId: user._id, sku: item.sku, kind: 'item', status: 'active', source: 'snowflakes', paymentId: null, subscriptionId: null, accessUntil: null, renewing: false, revokedReason: null, createdAt: now, updatedAt: now },
      { upsert: true },
    );
    const fresh = await db.users.findOne({ _id: user._id }, { projection: { wallet: 1 } });
    send(res, 200, { unlocked: item.id, balance: fresh?.wallet?.balance ?? 0 });
  });

  router.get('/character', requireUser(), async (req, res) => {
    const user = mustUser(req);
    send(res, 200, await characterInfo(deps, user._id, currentSeason(deps, req).id));
  });

  router.post('/character/claim', requireUser(), requirePhase('open', 'reveal'), async (req, res) => {
    const user = mustUser(req);
    const { stage } = parse(characterClaimSchema, req.body);
    const season = currentSeason(deps, req);
    const info = await characterInfo(deps, user._id, season.id);
    const reward = info.rewards.find((r) => r.stage === stage);
    if (!reward || !reward.reached) throw fail.forbidden('STAGE_NOT_REACHED', 'Pırıl henüz bu aşamaya ulaşmadı.');
    const ok = await award(deps, user._id, 'character', reward.amount, `character:${season.id}:${stage}`);
    if (!ok) throw fail.conflict('ALREADY_CLAIMED', 'Bu ödülü zaten aldın.');
    send(res, 200, { awarded: reward.amount, character: await characterInfo(deps, user._id, season.id) });
  });
}
