// Yetkiler (entitlements): Premium Deluxe aboneliği her şeyi açar; tekil premium
// ürünler yalnızca kendilerini açar. Tek doğruluk kaynağı Dodo webhook'larıdır.
import type { Deps } from '../../deps.ts';
import type { Database } from '../../db/types.ts';
import type { EntitlementDoc, UserDoc } from '../../db/models.ts';
import { catalogBySku, type CatalogItem } from '../../../../shared/catalog.ts';
import { normalizeEmail } from '../../../../shared/schemas.ts';
import type { Access } from '../../../../shared/types.ts';

export const EMPTY_ACCESS: Access = Object.freeze({ deluxe: false, deluxeUntil: null, items: [] as string[] }) as Access;
export const DELUXE_SKUS = ['deluxe_monthly', 'deluxe_season'] as const;

export async function getAccess(db: Database, userId: string, now: number): Promise<Access> {
  const list = await db.entitlements.find({ userId, status: 'active' }, { limit: 500 });
  let deluxe = false;
  let until: Date | null = null;
  const items: string[] = [];
  for (const e of list) {
    if (e.kind === 'deluxe') {
      if (!e.accessUntil || e.accessUntil.getTime() > now) {
        deluxe = true;
        if (e.accessUntil && (!until || e.accessUntil > until)) until = e.accessUntil;
      }
    } else items.push(e.sku);
  }
  return { deluxe, deluxeUntil: until ? until.toISOString() : null, items };
}

export function canUse(item: CatalogItem, access: Access): boolean {
  if (item.access === 'free' || access.deluxe) return true;
  return (item.access === 'purchasable' || item.access === 'snowflakes') && Boolean(item.sku) && access.items.includes(item.sku as string);
}

export function skuForProduct(deps: Deps, productId: string): string | null {
  for (const [sku, id] of Object.entries(deps.config.billing.products)) if (id === productId) return sku;
  return null;
}

async function upsertEntitlement(deps: Deps, user: UserDoc, sku: string, patch: Partial<EntitlementDoc>) {
  const id = `${user._id}:${sku}`;
  const now = deps.clock.date();
  const existing = await deps.db.entitlements.findOne({ _id: id });
  const doc: EntitlementDoc = {
    _id: id,
    userId: user._id,
    sku,
    kind: (DELUXE_SKUS as readonly string[]).includes(sku) ? 'deluxe' : 'item',
    status: 'active',
    source: 'dodo',
    paymentId: null,
    subscriptionId: null,
    accessUntil: null,
    renewing: false,
    revokedReason: null,
    createdAt: existing?.createdAt ?? now,
    ...existing,
    ...patch,
    updatedAt: now,
  };
  await deps.db.entitlements.replaceOne({ _id: id }, doc, { upsert: true });
}

type Json = Record<string, any>;

async function resolveUser(deps: Deps, data: Json): Promise<UserDoc | null> {
  const uid = data?.metadata?.uid;
  if (typeof uid === 'string') {
    const user = await deps.db.users.findOne({ _id: uid });
    if (user) return user;
  }
  const email = data?.customer?.email;
  return typeof email === 'string' ? deps.db.users.findOne({ normalizedEmail: normalizeEmail(email) }) : null;
}

const asDate = (v: unknown): Date | null => {
  if (typeof v !== 'string') return null;
  const ms = Date.parse(v);
  return Number.isNaN(ms) ? null : new Date(ms);
};

// Webhook olayını işler; dönen dize günlükte ve billing_events kaydında saklanır.
export async function handleBillingEvent(deps: Deps, type: string, data: Json): Promise<string> {
  const { db } = deps;
  const user = await resolveUser(deps, data);
  const customerId = data?.customer?.customer_id;
  if (user && typeof customerId === 'string' && user.billing?.dodoCustomerId !== customerId) {
    await db.users.updateOne({ _id: user._id }, { $set: { 'billing.dodoCustomerId': customerId } });
  }

  switch (type) {
    case 'payment.succeeded': {
      if (data.subscription_id) return 'subscription_payment_ignored';
      if (!user) return 'user_not_found';
      const cart: Json[] = Array.isArray(data.product_cart) ? data.product_cart : [];
      const skus = cart.map((p) => skuForProduct(deps, String(p.product_id ?? ''))).filter((s): s is string => Boolean(s));
      if (!skus.length && typeof data.metadata?.sku === 'string') skus.push(data.metadata.sku);
      let granted = 0;
      for (const sku of skus) {
        if (!catalogBySku(sku)) continue;
        await upsertEntitlement(deps, user, sku, { status: 'active', paymentId: String(data.payment_id ?? ''), revokedReason: null });
        granted++;
      }
      return granted ? `granted:${granted}` : 'no_known_products';
    }
    case 'refund.succeeded': {
      const paymentId = String(data.payment_id ?? '');
      if (!paymentId) return 'missing_payment_id';
      const n = await db.entitlements.updateMany({ paymentId, status: 'active' }, { $set: { status: 'revoked', revokedReason: 'refund', updatedAt: deps.clock.date() } });
      return `revoked:${n}`;
    }
    case 'subscription.active':
    case 'subscription.renewed':
    case 'subscription.plan_changed':
    case 'subscription.updated': {
      if (!user) return 'user_not_found';
      const sku = skuForProduct(deps, String(data.product_id ?? '')) ?? (typeof data.metadata?.sku === 'string' ? data.metadata.sku : null);
      if (!sku || !(DELUXE_SKUS as readonly string[]).includes(sku)) return 'unknown_subscription_product';
      const status = String(data.status ?? 'active');
      if (status !== 'active') return `status_${status}_ignored`;
      for (const other of DELUXE_SKUS) {
        if (other !== sku) await db.entitlements.updateMany({ userId: user._id, sku: other, status: 'active' }, { $set: { status: 'revoked', revokedReason: 'plan_changed' } });
      }
      await upsertEntitlement(deps, user, sku, {
        status: 'active',
        subscriptionId: String(data.subscription_id ?? ''),
        accessUntil: asDate(data.next_billing_date),
        renewing: !data.cancel_at_next_billing_date,
        revokedReason: null,
      });
      return 'deluxe_active';
    }
    case 'subscription.cancelled': {
      const subscriptionId = String(data.subscription_id ?? '');
      const until = asDate(data.next_billing_date) ?? asDate(data.expires_at);
      const now = deps.clock.now();
      if (until && until.getTime() > now) {
        const n = await db.entitlements.updateMany({ subscriptionId, status: 'active' }, { $set: { renewing: false, accessUntil: until, revokedReason: 'cancelled_at_period_end' } });
        return `cancel_scheduled:${n}`;
      }
      const n = await db.entitlements.updateMany({ subscriptionId, status: 'active' }, { $set: { status: 'revoked', renewing: false, revokedReason: 'cancelled' } });
      return `revoked:${n}`;
    }
    case 'subscription.expired':
    case 'subscription.failed':
    case 'subscription.on_hold':
    case 'subscription.paused': {
      const subscriptionId = String(data.subscription_id ?? '');
      const n = await db.entitlements.updateMany({ subscriptionId, status: 'active' }, { $set: { status: 'revoked', renewing: false, revokedReason: type.split('.')[1] ?? 'ended' } });
      return `revoked:${n}`;
    }
    case 'dispute.opened':
      deps.log.warn('dispute_opened', { paymentId: data.payment_id ?? null });
      return 'dispute_logged';
    default:
      return 'ignored';
  }
}
