// Dodo Payments'ta bulunması gereken ürünler (Premium Deluxe planları + tekil premium öğeler).
// Hem sunucu (açılışta kendiliğinden eşitler) hem scripts/dodo-setup.mjs aynı tanımı kullanır.
// Ürünler adıyla eşleştirilir: aynı adlı ürün varsa yeniden kullanılır, yoksa oluşturulur.
import { ALL_ITEMS, PLANS } from './catalog.ts';

export const DODO_BRAND = 'Vela Glow Tree';

export interface DodoProductSpec {
  sku: string;
  name: string;
  description: string;
  tax_category: 'saas' | 'digital_products';
  price: Record<string, unknown>;
}

export function dodoProductSpecs(): DodoProductSpec[] {
  return [
    ...PLANS.map((p) => ({
      sku: p.id,
      name: `${DODO_BRAND} · ${p.name}`,
      description: `${p.perks.join(' · ')}. Dijital erişim; istediğin an iptal edebilirsin.`,
      tax_category: 'saas' as const,
      price: {
        type: 'recurring_price',
        price: p.priceCents,
        currency: 'USD',
        discount: 0,
        purchasing_power_parity: false,
        payment_frequency_count: 1,
        payment_frequency_interval: p.interval === 'month' ? 'Month' : 'Year',
        subscription_period_count: 20,
        subscription_period_interval: 'Year',
        trial_period_days: 0,
        tax_inclusive: false,
      },
    })),
    ...ALL_ITEMS.filter((i) => i.access === 'purchasable' && i.sku).map((i) => ({
      sku: i.sku as string,
      name: `${DODO_BRAND} · ${i.name}`,
      description: `${i.description} Tek seferlik dijital öğe; hesabına kalıcı olarak tanımlanır.`,
      tax_category: 'digital_products' as const,
      price: { type: 'one_time_price', price: i.priceCents ?? 149, currency: 'USD', discount: 0, purchasing_power_parity: false, tax_inclusive: false },
    })),
  ];
}
