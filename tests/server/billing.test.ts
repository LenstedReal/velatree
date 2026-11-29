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

  test('test modunda alınan Premium canlı moda taşınmaz; canlı alım çalışır', async () => {
    const user = await registerVerified(app, 'mod@ornek.com', 'Mod');
    const me = (await user.get('/api/v1/session')).json.user;
    const sub = (id: string, cus: string) => ({ type: 'subscription.active', data: { payload_type: 'Subscription', subscription_id: id, product_id: 'pdt_deluxe_m', status: 'active', next_billing_date: '2027-01-10T00:00:00Z', customer: { customer_id: cus, email: 'mod@ornek.com' }, metadata: { uid: me.id, app: 'velatree' } } });
    assert.equal((await deliver(app.client(), 'msg_mode_t', sub('sub_test', 'cus_test'))).json.outcome, 'deluxe_active');
    assert.equal((await user.get('/api/v1/billing/entitlements')).json.portalAvailable, true);
    const billing = app.deps.config.billing as { environment: 'test_mode' | 'live_mode' };
    billing.environment = 'live_mode';
    try {
      const live = (await user.get('/api/v1/billing/entitlements')).json;
      assert.equal(live.access.deluxe, false, 'test kartıyla alınan Premium canlıda geçersiz');
      assert.equal(live.items.length, 0);
      assert.equal(live.portalAvailable, false, 'test müşteri kimliği canlı portalda kullanılmaz');
      assert.equal((await deliver(app.client(), 'msg_mode_l', sub('sub_live', 'cus_live'))).json.outcome, 'deluxe_active');
      const after = (await user.get('/api/v1/billing/entitlements')).json;
      assert.equal(after.access.deluxe, true);
      assert.equal(after.portalAvailable, true);
    } finally {
      billing.environment = 'test_mode';
    }
  });

  test('abonelik ödemesi iade edilince Deluxe biter; başka projenin olayları yok sayılır', async () => {
    const user = await registerVerified(app, 'iade@ornek.com', 'İade');
    const me = (await user.get('/api/v1/session')).json.user;
    const customer = { customer_id: 'cus_iade', email: 'iade@ornek.com' };
    await deliver(app.client(), 'msg_ia_pay', { type: 'payment.succeeded', data: { payload_type: 'Payment', payment_id: 'pay_sub_1', subscription_id: 'sub_iade', customer, metadata: { uid: me.id } } });
    await deliver(app.client(), 'msg_ia_sub', { type: 'subscription.active', data: { payload_type: 'Subscription', subscription_id: 'sub_iade', product_id: 'pdt_deluxe_m', status: 'active', next_billing_date: '2027-01-10T00:00:00Z', customer, metadata: { uid: me.id } } });
    assert.equal((await user.get('/api/v1/session')).json.access.deluxe, true);
    const ref = await deliver(app.client(), 'msg_ia_ref', { type: 'refund.succeeded', data: { payload_type: 'Refund', payment_id: 'pay_sub_1', refund_id: 'ref_sub_1' } });
    assert.equal(ref.json.outcome, 'revoked:1');
    assert.equal((await user.get('/api/v1/session')).json.access.deluxe, false, 'iade sonrası dönem sonunu beklemeden kapanır');
    const other = await deliver(app.client(), 'msg_ia_other', { type: 'payment.succeeded', data: { payload_type: 'Payment', payment_id: 'pay_old', product_cart: [{ product_id: 'pdt_aurora' }], customer, metadata: { uid: me.id, app: 'x69', sku: 'item_orn_bauble_aurora' } } });
    assert.equal(other.json.outcome, 'other_app_ignored');
    assert.deepEqual((await user.get('/api/v1/session')).json.access.items, []);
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

describe('Dodo ürünleri kendiliğinden eşitlenir (DODO_PRODUCT_MAP girilmeden)', () => {
  test('var olan ürün yeniden kullanılır, eksikler bir kez oluşturulur; Premium düğmesi açılır', async () => {
    const calls: Array<{ method: string; path: string; body: any }> = [];
    const uploads: Array<{ id: string; type: string; size: number }> = [];
    let n = 0;
    const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
      const u = new URL(String(url));
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : null;
      calls.push({ method: init?.method ?? 'GET', path: u.pathname + u.search, body });
      if (u.pathname === '/products' && (init?.method ?? 'GET') === 'GET') {
        return new Response(JSON.stringify({ items: [{ product_id: 'pdt_var_olan', name: 'Vela Glow Tree · Premium Deluxe', is_archived: false, image: 'https://cdn.example/var-olan.jpg' }] }), { status: 200 });
      }
      if (u.pathname === '/products' && init?.method === 'POST') return new Response(JSON.stringify({ product_id: `pdt_yeni_${++n}` }), { status: 200 });
      const img = /^\/products\/([^/]+)\/images$/.exec(u.pathname);
      if (img && init?.method === 'PUT') return new Response(JSON.stringify({ url: `https://s3.test.example/yukle/${img[1]}?imza=1`, image_id: null }), { status: 200 });
      if (u.hostname === 's3.test.example' && init?.method === 'PUT') { uploads.push({ id: u.pathname.split('/').pop() ?? '', type: (init.headers as Record<string, string>)['Content-Type'], size: (init.body as Uint8Array).byteLength }); return new Response(null, { status: 200 }); }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;
    const app = await startTestApp({ DODO_PAYMENTS_API_KEY: 'test_key_abc', DODO_API_BASE_URL: 'https://test.dodo.example' }, { fetch: fakeFetch });
    try {
      const cat = await app.client().get('/api/v1/catalog');
      assert.equal(cat.status, 200);
      assert.ok(cat.json.plans.every((p: { available: boolean }) => p.available), 'planlar satın alınabilir');
      const products = app.deps.config.billing.products;
      assert.equal(products.deluxe_monthly, 'pdt_var_olan', 'aynı adlı ürün yeniden kullanılır');
      const posts = calls.filter((c) => c.method === 'POST' && c.path === '/products');
      assert.equal(posts.length, Object.keys(products).length - 1);
      assert.ok(posts.every((c) => c.body.name.startsWith('Vela Glow Tree · ')));
      // Görseli olmayan (yeni) ürünlere görsel yüklenir; görseli olan ürüne dokunulmaz
      for (let i = 0; i < 100 && uploads.length < posts.length; i++) await new Promise((r) => setTimeout(r, 10));
      assert.equal(uploads.length, posts.length);
      assert.ok(uploads.every((u) => u.type === 'image/jpeg' && u.size > 1000));
      assert.ok(!uploads.some((u) => u.id === 'pdt_var_olan'));
      await app.client().get('/api/v1/catalog');
      assert.equal(calls.filter((c) => c.method === 'POST' && c.path === '/products').length, posts.length, 'ikinci kez oluşturulmaz');
    } finally {
      await app.close();
    }
  });

  test('Dodo hata verirse her istekte tekrar denenmez; 5 dk sonra yeniden dener', async () => {
    let gets = 0;
    const failingFetch = (async (url: string | URL, init?: RequestInit) => {
      const u = new URL(String(url));
      if (u.pathname === '/products' && (init?.method ?? 'GET') === 'GET') {
        gets++;
        return new Response('{"message":"Unauthorized"}', { status: 401 });
      }
      return new Response('{}', { status: 404 });
    }) as unknown as typeof fetch;
    const app = await startTestApp({ DODO_PAYMENTS_API_KEY: 'yanlis_anahtar', DODO_API_BASE_URL: 'https://test.dodo.example' }, { fetch: failingFetch });
    try {
      const first = await app.client().get('/api/v1/catalog');
      assert.equal(first.status, 200, 'katalog yine açılır');
      assert.ok(first.json.plans.every((p: { available: boolean }) => !p.available), 'ödeme kapalı görünür');
      const afterFirst = gets;
      assert.ok(afterFirst >= 1);
      await app.client().get('/api/v1/catalog');
      await app.client().get('/api/v1/catalog');
      assert.equal(gets, afterFirst, 'bekleme süresinde Dodo’ya tekrar gidilmez');
      app.clock.advance(5 * 60_000 + 1);
      await app.client().get('/api/v1/catalog');
      assert.equal(gets, afterFirst + 1, '5 dk sonra yeniden denenir');
    } finally {
      await app.close();
    }
  });
});

describe('Test anahtarıyla ödeme yalnızca test edenlere açık', () => {
  test('listede olmayan kullanıcı ödeme sayfası açamaz ve düğmeler kapalı görünür; listedeki açabilir', async () => {
    const checkouts: string[] = [];
    const fakeFetch = (async (url: string | URL) => {
      checkouts.push(new URL(String(url)).pathname);
      return new Response(JSON.stringify({ session_id: 'cks_t', checkout_url: 'https://test.checkout.dodopayments.com/session/cks_t' }), { status: 200 });
    }) as unknown as typeof fetch;
    const app = await startTestApp({
      DODO_PAYMENTS_API_KEY: 'test_key_abc',
      DODO_API_BASE_URL: 'https://test.dodo.example',
      DODO_PRODUCT_MAP: JSON.stringify({ deluxe_monthly: 'pdt_deluxe_m' }),
      BILLING_TEST_EMAILS: 'Deneyen@Ornek.com, ikinci@ornek.com',
    }, { fetch: fakeFetch });
    try {
      const other = await registerVerified(app, 'baskasi@ornek.com', 'Başkası');
      assert.equal((await other.get('/api/v1/session')).json.features.billing, false, 'herkese kapalı görünür');
      const denied = await other.post('/api/v1/billing/checkout', { sku: 'deluxe_monthly', acceptDigitalDelivery: true });
      assert.equal(denied.status, 503);
      assert.equal(denied.json.error.code, 'BILLING_NOT_CONFIGURED');
      assert.equal(checkouts.length, 0, "Dodo'ya istek gitmez");

      const tester = await registerVerified(app, 'deneyen@ornek.com', 'Deneyen');
      assert.equal((await tester.get('/api/v1/session')).json.features.billing, true);
      const ok = await tester.post('/api/v1/billing/checkout', { sku: 'deluxe_monthly', acceptDigitalDelivery: true });
      assert.equal(ok.status, 201);
      assert.equal(checkouts.length, 1);
    } finally {
      await app.close();
    }
  });
});

describe('Canlı modda kademeli açılış', () => {
  const fakeFetch = (async () => new Response(JSON.stringify({ session_id: 'cks_l', checkout_url: 'https://checkout.dodopayments.com/session/cks_l' }), { status: 200 })) as unknown as typeof fetch;
  const env = { DODO_PAYMENTS_API_KEY: 'live_key_abc', DODO_PAYMENTS_ENVIRONMENT: 'live_mode', DODO_API_BASE_URL: 'https://live.dodo.example', DODO_PRODUCT_MAP: JSON.stringify({ deluxe_monthly: 'pdt_deluxe_m' }) };

  test('BILLING_TEST_EMAILS doluyken canlıda da yalnızca listedekiler öder', async () => {
    const app = await startTestApp({ ...env, BILLING_TEST_EMAILS: 'sahip@ornek.com' }, { fetch: fakeFetch });
    try {
      const other = await registerVerified(app, 'musteri@ornek.com', 'Müşteri');
      assert.equal((await other.get('/api/v1/session')).json.features.billing, false);
      assert.equal((await other.post('/api/v1/billing/checkout', { sku: 'deluxe_monthly', acceptDigitalDelivery: true })).status, 503);
      const owner = await registerVerified(app, 'sahip@ornek.com', 'Sahip');
      assert.equal((await owner.post('/api/v1/billing/checkout', { sku: 'deluxe_monthly', acceptDigitalDelivery: true })).status, 201);
    } finally {
      await app.close();
    }
  });

  test('değişken silinince canlıda herkes öder', async () => {
    const app = await startTestApp(env, { fetch: fakeFetch });
    try {
      const anyone = await registerVerified(app, 'herkes@ornek.com', 'Herkes');
      assert.equal((await anyone.get('/api/v1/session')).json.features.billing, true);
      assert.equal((await anyone.post('/api/v1/billing/checkout', { sku: 'deluxe_monthly', acceptDigitalDelivery: true })).status, 201);
    } finally {
      await app.close();
    }
  });
});
