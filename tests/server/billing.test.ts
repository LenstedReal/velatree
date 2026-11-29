import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { registerVerified, startTestApp, START, WEBHOOK_SECRET } from './helpers.ts';
import { signWebhook } from '../../server/src/modules/billing/provider.ts';

describe('Premium ve Dodo Payments', () => {
  let app: Awaited<ReturnType<typeof startTestApp>>;
  let dodoRequests: Array<{ path: string; auth: string; body: any }> = [];
  const mock = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      dodoRequests.push({ path: req.url ?? '', auth: req.headers.authorization ?? '', body: raw ? JSON.parse(raw) : null });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ session_id: 'cks_test_123', checkout_url: 'https://test.checkout.dodopayments.com/session/cks_test_123' }));
    });
  });

  before(async () => {
    await new Promise<void>((r) => mock.listen(0, '127.0.0.1', r));
    const port = (mock.address() as AddressInfo).port;
    app = await startTestApp({
      DODO_PAYMENTS_API_KEY: 'test_key_abc',
      DODO_API_BASE_URL: `http://127.0.0.1:${port}`,
      DODO_PRODUCT_MAP: JSON.stringify({ deluxe_monthly: 'pdt_deluxe_m', item_orn_bauble_aurora: 'pdt_aurora' }),
    });
  });
  after(async () => {
    await app.close();
    await new Promise<void>((r) => mock.close(() => r()));
  });

  const deliver = (client: ReturnType<typeof app.client>, id: string, payload: unknown, secret = WEBHOOK_SECRET) => {
    const body = JSON.stringify(payload);
    const ts = String(Math.floor(START / 1000));
    return client.req('POST', '/api/v1/billing/webhooks/dodo', body, {
      'Content-Type': 'application/json',
      'webhook-id': id,
      'webhook-timestamp': ts,
      'webhook-signature': `v1,${signWebhook(secret, id, ts, body)}`,
    });
  };

  test('checkout oturumu sunucuda oluşturulur; API anahtarı ve kullanıcı kimliği doğru gider', async () => {
    const c = await registerVerified(app, 'alici@ornek.com', 'Alıcı');
    const r = await c.post('/api/v1/billing/checkout', { sku: 'item_orn_bauble_aurora', acceptDigitalDelivery: true });
    assert.equal(r.status, 201);
    assert.match(r.json.checkoutUrl, /^https:\/\/test\.checkout/);
    const sent = dodoRequests.at(-1);
    assert.equal(sent?.path, '/checkouts');
    assert.equal(sent?.auth, 'Bearer test_key_abc');
    assert.equal(sent?.body.product_cart[0].product_id, 'pdt_aurora');
    assert.equal(sent?.body.metadata.sku, 'item_orn_bauble_aurora');
    assert.ok(sent?.body.metadata.uid);
  });

  test('yapılandırılmamış ürün için dürüst 503 döner', async () => {
    const c = await registerVerified(app, 'bekle@ornek.com', 'Bekle');
    const r = await c.post('/api/v1/billing/checkout', { sku: 'deluxe_season', acceptDigitalDelivery: true });
    assert.equal(r.status, 503);
    assert.equal(r.json.error.code, 'BILLING_NOT_CONFIGURED');
  });

  test('imzasız ya da yanlış imzalı webhook reddedilir', async () => {
    const c = app.client();
    const r = await deliver(c, 'msg_bad', { type: 'payment.succeeded', data: {} }, `whsec_${Buffer.from('yanlis-anahtar-yanlis-anahtar').toString('base64')}`);
    assert.equal(r.status, 401);
  });

  test('payment.succeeded ürünü açar; tekrar teslimat idempotent; iade geri alır', async () => {
    const buyer = await registerVerified(app, 'premium@ornek.com', 'Premium');
    const me = (await buyer.get('/api/v1/session')).json.user;
    const event = { type: 'payment.succeeded', business_id: 'bus_1', timestamp: new Date(START).toISOString(), data: { payload_type: 'Payment', payment_id: 'pay_1', subscription_id: null, customer: { customer_id: 'cus_1', email: 'premium@ornek.com', name: 'Premium' }, product_cart: [{ product_id: 'pdt_aurora', quantity: 1 }], metadata: { uid: me.id, sku: 'item_orn_bauble_aurora' } } };
    const first = await deliver(app.client(), 'msg_pay_1', event);
    assert.equal(first.status, 200);
    assert.equal(first.json.outcome, 'granted:1');
    const dup = await deliver(app.client(), 'msg_pay_1', event);
    assert.equal(dup.json.duplicate, true);
    const access = (await buyer.get('/api/v1/session')).json.access;
    assert.deepEqual(access.items, ['item_orn_bauble_aurora']);

    const refund = await deliver(app.client(), 'msg_ref_1', { type: 'refund.succeeded', data: { payload_type: 'Refund', payment_id: 'pay_1', refund_id: 'ref_1' } });
    assert.equal(refund.json.outcome, 'revoked:1');
    assert.deepEqual((await buyer.get('/api/v1/session')).json.access.items, []);
  });

  test('abonelik aktif olunca Deluxe açılır, premium sahne kullanılabilir; süre dolunca kapanır', async () => {
    const user = await registerVerified(app, 'deluxe@ornek.com', 'Deluxe');
    const me = (await user.get('/api/v1/session')).json.user;
    const active = await deliver(app.client(), 'msg_sub_1', { type: 'subscription.active', data: { payload_type: 'Subscription', subscription_id: 'sub_1', product_id: 'pdt_deluxe_m', status: 'active', next_billing_date: '2027-01-10T00:00:00Z', customer: { customer_id: 'cus_2', email: 'deluxe@ornek.com' }, metadata: { uid: me.id } } });
    assert.equal(active.json.outcome, 'deluxe_active');
    const s = await user.get('/api/v1/session');
    assert.equal(s.json.access.deluxe, true);
    assert.equal(s.json.limits.trees, 20);
    const tree = await user.post('/api/v1/trees', { title: 'Altın', modelId: 'tree_golden_heirloom', sceneId: 'golden_sunset', topperId: 'topper_crown_gold' });
    assert.equal(tree.status, 201);
    const del = await user.del('/api/v1/users/me', { password: 'kuzey-isigi-2026', confirm: 'SİL' });
    assert.equal(del.status, 409, 'yenilenen abonelik varken hesap silinmez');
    await deliver(app.client(), 'msg_sub_2', { type: 'subscription.expired', data: { subscription_id: 'sub_1' } });
    assert.equal((await user.get('/api/v1/session')).json.access.deluxe, false);
  });
});
