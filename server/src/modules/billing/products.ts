// Dodo ürünlerini kendiliğinden eşitler: DODO_PRODUCT_MAP girilmemişse sunucu açılışta Dodo'daki ürünleri
// okur, eksikleri oluşturur ve eşlemeyi bellekte tutar. Böylece kurulumda betik çalıştırıp JSON kopyalamak gerekmez.
// Aynı adlı ürün varsa yeniden kullanılır (tekrar güvenli). Ödeme bildirimleri ürün eşlemesi olmasa da
// ödeme kaydındaki "sku" bilgisinden çalışır; eşleme yalnızca yeni ödeme sayfası açmak için gerekir.
import type { Deps } from '../../deps.ts';
import { dodoProductSpecs } from '../../../../shared/dodo-products.ts';

const inflight = new WeakMap<object, Promise<void>>();
const failedAt = new WeakMap<object, number>();
// Dodo hata verirse (yanlış anahtar, kesinti) her /catalog isteğinde yeniden denemek yerine 5 dk bekle.
const RETRY_AFTER_MS = 5 * 60_000;

export function ensureDodoProducts(deps: Deps): Promise<void> {
  const b = deps.config.billing;
  if (!b.enabled || !b.apiKey || !deps.dodo || Object.keys(b.products).length) return Promise.resolve();
  const lastFail = failedAt.get(b);
  if (lastFail !== undefined && deps.clock.now() - lastFail < RETRY_AFTER_MS) return Promise.resolve();
  let p = inflight.get(b);
  if (!p) {
    p = syncProducts(deps)
      .then(() => { failedAt.delete(b); })
      .catch((err) => {
        failedAt.set(b, deps.clock.now());
        deps.log.error('dodo_products_failed', { err });
      })
      .finally(() => inflight.delete(b));
    inflight.set(b, p);
  }
  return p;
}

async function syncProducts(deps: Deps) {
  const b = deps.config.billing;
  const call = async (method: string, path: string, body?: unknown) => {
    const res = await deps.fetch(`${b.apiBaseUrl}${path}`, {
      method,
      headers: { Authorization: `Bearer ${b.apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`dodo ${method} ${path} → ${res.status} ${text.slice(0, 200)}`);
    return text ? JSON.parse(text) : null;
  };
  const existing: Array<{ product_id: string; name: string; is_archived?: boolean }> = [];
  for (let page = 0; page < 20; page++) {
    const r = await call('GET', `/products?page_size=100&page_number=${page}`);
    const items = (r?.items ?? []) as typeof existing;
    existing.push(...items);
    if (items.length < 100) break;
  }
  const map: Record<string, string> = {};
  let created = 0;
  for (const spec of dodoProductSpecs()) {
    const found = existing.find((p) => p.name === spec.name && !p.is_archived);
    if (found) {
      map[spec.sku] = found.product_id;
      continue;
    }
    const { sku, ...body } = spec;
    const made = await call('POST', '/products', body);
    map[sku] = String(made.product_id);
    created++;
  }
  Object.assign(b.products, map);
  deps.log.info('dodo_products_ready', { count: Object.keys(map).length, created, environment: b.environment });
}
