// Dodo Payments ürün kurulumu: Premium Deluxe planlarını ve tekil premium ürünleri Dodo'da
// oluşturur (aynı adla varsa yeniden kullanır) ve DODO_PRODUCT_MAP satırını üretir.
// Not: Sunucu DODO_PRODUCT_MAP boşsa aynı işi açılışta kendiliğinden yapar; bu betik isteğe bağlıdır.
//
// Kullanım (anahtarı sohbet/commit'e değil yalnızca kendi terminaline gir):
//   DODO_PAYMENTS_API_KEY=… DODO_PAYMENTS_ENVIRONMENT=test_mode node scripts/dodo-setup.mjs [--dry-run]
// Canlıya geçince aynı komutu live_mode ve canlı anahtarla bir kez daha çalıştır.
import { dodoProductSpecs } from '../shared/dodo-products.ts';

const key = process.env.DODO_PAYMENTS_API_KEY;
const mode = process.env.DODO_PAYMENTS_ENVIRONMENT === 'live_mode' ? 'live_mode' : 'test_mode';
const dry = process.argv.includes('--dry-run');
const base = mode === 'live_mode' ? 'https://live.dodopayments.com' : 'https://test.dodopayments.com';

if (!key && !dry) {
  console.error('✖ DODO_PAYMENTS_API_KEY ortam değişkeni yok. (Dodo → Developer → API Keys)');
  process.exit(1);
}

async function dodo(method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${text.slice(0, 300)}`);
  return json;
}

const desired = dodoProductSpecs();

async function listAll() {
  const out = [];
  for (let page = 0; page < 20; page++) {
    const r = await dodo('GET', `/products?page_size=100&page_number=${page}`);
    const items = r?.items ?? [];
    out.push(...items);
    if (items.length < 100) break;
  }
  return out;
}

const map = {};
if (dry) {
  console.log(`• Kuru çalışma (${mode}): ${desired.length} ürün oluşturulacak:`);
  for (const d of desired) console.log(`  - ${d.sku.padEnd(30)} ${d.name}  ${(d.price.price / 100).toFixed(2)} USD ${d.price.type === 'recurring_price' ? `/ ${d.price.payment_frequency_interval}` : ''}`);
  process.exit(0);
}

console.log(`• Dodo (${mode}) ürünleri okunuyor…`);
const existing = await listAll();
for (const d of desired) {
  const found = existing.find((p) => p.name === d.name && !p.is_archived);
  if (found) {
    map[d.sku] = found.product_id;
    console.log(`  = ${d.sku.padEnd(30)} ${found.product_id} (zaten var)`);
    continue;
  }
  const { sku, ...body } = d;
  const created = await dodo('POST', '/products', body);
  map[sku] = created.product_id;
  console.log(`  + ${sku.padEnd(30)} ${created.product_id}`);
}

console.log('\n✓ Tamam. Render → velatree-api → Environment → DODO_PRODUCT_MAP değerine tek satır olarak yapıştır:\n');
console.log(JSON.stringify(map));
console.log(`\nSonraki adım: Dodo → Developer → Webhooks → Add endpoint
  URL   : https://velatree.lenstedreal.xyz/api/v1/billing/webhooks/dodo
  Olaylar: payment.succeeded, refund.succeeded, dispute.opened,
          subscription.active, subscription.renewed, subscription.updated, subscription.plan_changed,
          subscription.on_hold, subscription.paused, subscription.cancelled, subscription.expired, subscription.failed
  Çıkan imzalama anahtarını Render'da DODO_PAYMENTS_WEBHOOK_KEY olarak kaydet.`);
