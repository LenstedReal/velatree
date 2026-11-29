import type { Deps } from '../../deps.ts';
import { fail, parse, rateLimit, send, type Handler, type RouterLike } from '../../http/kit.ts';
import { DuplicateKeyError } from '../../db/types.ts';
import { checkoutSchema } from '../../../../shared/schemas.ts';
import { catalogBySku, planById } from '../../../../shared/catalog.ts';
import { enforce, mustUser, requirePhase, requireUser } from '../auth/guards.ts';
import { DELUXE_SKUS, billingOpenFor, customerIdFor, getAccess, handleBillingEvent, inCurrentMode } from './service.ts';
import { verifyWebhook } from './provider.ts';
import { ensureDodoProducts } from './products.ts';

const HOUR = 3_600_000;

export function registerBillingRoutes(router: RouterLike, deps: Deps) {
  const { db, clock, limiter, config } = deps;

  router.get('/billing/entitlements', requireUser(), async (req, res) => {
    const user = mustUser(req);
    const list = (await db.entitlements.find({ userId: user._id }, { sort: { createdAt: -1 }, limit: 200 })).filter((e) => inCurrentMode(deps, e));
    send(res, 200, {
      access: await getAccess(deps, user._id, clock.now()),
      items: list.map((e) => ({ sku: e.sku, kind: e.kind, source: e.source, status: e.status, renewing: e.renewing, accessUntil: e.accessUntil?.toISOString() ?? null, createdAt: e.createdAt.toISOString() })),
      portalAvailable: Boolean(customerIdFor(deps, user) && deps.dodo),
    });
  });

  router.post('/billing/checkout', requireUser(), requirePhase('open'), rateLimit(limiter, 'checkout', 10, HOUR, (req) => mustUser(req)._id), async (req, res) => {
    const user = mustUser(req);
    enforce(user, 'billing.checkout');
    if (!billingOpenFor(deps, user)) throw fail.unavailable('BILLING_NOT_CONFIGURED', 'Ödemeler çok yakında açılıyor.');
    const { sku } = parse(checkoutSchema, req.body);
    const isDeluxe = (DELUXE_SKUS as readonly string[]).includes(sku);
    const item = isDeluxe ? null : catalogBySku(sku);
    if (!isDeluxe && (!item || item.access !== 'purchasable')) throw fail.badRequest('UNKNOWN_SKU', 'Bu ürün satın alınamıyor.');
    if (isDeluxe && !planById(sku)) throw fail.badRequest('UNKNOWN_SKU', 'Bu plan bulunamadı.');
    await ensureDodoProducts(deps); // DODO_PRODUCT_MAP yoksa ürünler ilk seferde kendiliğinden eşitlenir
    const productId = config.billing.products[sku];
    if (!deps.dodo || !productId) throw fail.unavailable('BILLING_NOT_CONFIGURED', 'Bu ürün için ödeme henüz açılmadı. Kısa süre içinde aktif olacak.');
    const access = await getAccess(deps, user._id, clock.now());
    if (isDeluxe && access.deluxe) throw fail.conflict('ALREADY_ACTIVE', 'Premium Deluxe zaten aktif.');
    if (!isDeluxe && (access.deluxe || access.items.includes(sku))) throw fail.conflict('ALREADY_OWNED', 'Bu ürün zaten sende.');
    const session = await deps.dodo.createCheckout({
      productId,
      customer: { email: user.email, name: user.displayName },
      returnUrl: `${config.app.baseUrl}/billing/return?sku=${encodeURIComponent(sku)}`,
      cancelUrl: `${config.app.baseUrl}/premium?cancelled=1`,
      metadata: { uid: user._id, sku, app: 'velatree' },
    });
    try {
      await db.checkouts.insertOne({ _id: session.sessionId, userId: user._id, sku, productId, createdAt: clock.date() });
    } catch (e) {
      if (!(e instanceof DuplicateKeyError)) throw e;
    }
    send(res, 201, { checkoutUrl: session.checkoutUrl });
  });

  router.post('/billing/portal', requireUser(), rateLimit(limiter, 'portal', 20, HOUR, (req) => mustUser(req)._id), async (req, res) => {
    const user = mustUser(req);
    const customerId = customerIdFor(deps, user);
    if (!deps.dodo || !customerId) throw fail.notFound('Henüz bir ödeme kaydın yok.');
    send(res, 200, await deps.dodo.createPortalSession(customerId));
  });
}

// Dodo → biz. Ham gövde ile imza doğrulanır; olay kimliğiyle tekrarlar ayıklanır; işleyiciler idempotenttir.
// Sezon kapalıyken de çalışır (abonelik yenilemeleri yıl boyu gelebilir).
export function dodoWebhookHandler(deps: Deps): Handler {
  const { db, clock, config } = deps;
  return async (req, res) => {
    if (!config.billing.webhookKey) throw fail.unavailable('BILLING_NOT_CONFIGURED', 'Webhook anahtarı tanımlı değil.');
    const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const headers = { id: req.get('webhook-id'), timestamp: req.get('webhook-timestamp'), signature: req.get('webhook-signature') };
    if (!verifyWebhook(config.billing.webhookKey, headers, raw, clock.now())) {
      deps.log.warn('webhook_rejected', { id: headers.id ?? null });
      throw fail.unauthenticated('Geçersiz imza.');
    }
    const webhookId = headers.id as string;
    if (await db.billingEvents.findOne({ _id: webhookId })) return send(res, 200, { duplicate: true });
    let event: { type?: unknown; data?: unknown };
    try {
      event = JSON.parse(raw.toString('utf8'));
    } catch {
      throw fail.badRequest('INVALID_JSON', 'Gövde okunamadı.');
    }
    const type = typeof event.type === 'string' ? event.type : 'unknown';
    const data = (event.data ?? {}) as Record<string, unknown>;
    const outcome = await handleBillingEvent(deps, type, data);
    const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
    try {
      await db.billingEvents.insertOne({ _id: webhookId, type, outcome, receivedAt: clock.date(), paymentId: str(data.payment_id), subscriptionId: str(data.subscription_id) });
    } catch (e) {
      if (!(e instanceof DuplicateKeyError)) throw e;
    }
    deps.log.info('webhook_processed', { type, outcome });
    send(res, 200, { received: true, outcome });
  };
}
