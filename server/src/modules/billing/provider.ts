// Dodo Payments istemcisi (REST, bağımlılıksız) ve Standard Webhooks imza doğrulaması.
// Belgeler: Checkout Session → POST /checkouts; imza → HMAC-SHA256(`${id}.${timestamp}.${gövde}`).
import { createHmac } from 'node:crypto';
import type { AppConfig } from '../../config/env.ts';
import { HttpError } from '../../http/kit.ts';
import { safeEqual, type Logger } from '../../lib/util.ts';

export interface CheckoutInput {
  productId: string;
  customer: { email: string; name: string };
  returnUrl: string;
  cancelUrl: string;
  metadata: Record<string, string>;
}

export interface DodoClient {
  createCheckout(input: CheckoutInput): Promise<{ sessionId: string; checkoutUrl: string }>;
  createPortalSession(customerId: string): Promise<{ url: string }>;
}

export function createDodoClient(billing: AppConfig['billing'], log: Logger, fetchImpl: typeof fetch = fetch): DodoClient | null {
  if (!billing.apiKey) return null;
  const call = async (method: string, path: string, body?: unknown) => {
    let res: Response;
    try {
      res = await fetchImpl(`${billing.apiBaseUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${billing.apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      log.error('dodo_unreachable', { err, path });
      throw new HttpError(502, 'PAYMENT_PROVIDER_UNAVAILABLE', 'Ödeme sağlayıcısına şu an ulaşılamıyor. Biraz sonra tekrar dene.');
    }
    const text = await res.text();
    if (!res.ok) {
      // Dodo'nun kendi hata metni (ör. hesap askıda, eksik ayar) günlüğe yazılır; anahtar ya da kart bilgisi içermez
      log.error('dodo_error', { status: res.status, path, reason: text.replace(/\s+/g, ' ').slice(0, 300) });
      throw new HttpError(502, 'PAYMENT_PROVIDER_ERROR', 'Ödeme başlatılamadı. Biraz sonra tekrar dene.', { providerStatus: res.status });
    }
    try {
      return (text ? JSON.parse(text) : {}) as Record<string, unknown>;
    } catch {
      throw new HttpError(502, 'PAYMENT_PROVIDER_ERROR', 'Ödeme sağlayıcısından beklenmeyen yanıt.');
    }
  };
  return {
    async createCheckout(input) {
      const json = await call('POST', '/checkouts', {
        product_cart: [{ product_id: input.productId, quantity: 1 }],
        customer: { email: input.customer.email, name: input.customer.name },
        return_url: input.returnUrl,
        cancel_url: input.cancelUrl,
        metadata: input.metadata,
        customization: { theme: 'dark', force_language: 'tr' },
        feature_flags: { allow_discount_code: true },
      });
      const sessionId = typeof json.session_id === 'string' ? json.session_id : null;
      const checkoutUrl = typeof json.checkout_url === 'string' ? json.checkout_url : null;
      if (!sessionId || !checkoutUrl) throw new HttpError(502, 'PAYMENT_PROVIDER_ERROR', 'Ödeme sayfası oluşturulamadı.');
      return { sessionId, checkoutUrl };
    },
    async createPortalSession(customerId) {
      const json = await call('POST', `/customers/${encodeURIComponent(customerId)}/customer-portal/session`);
      const url = typeof json.link === 'string' ? json.link : null;
      if (!url) throw new HttpError(502, 'PAYMENT_PROVIDER_ERROR', 'Müşteri portalı açılamadı.');
      return { url };
    },
  };
}

export interface WebhookHeaders {
  id?: string;
  timestamp?: string;
  signature?: string;
}

export function signWebhook(secret: string, id: string, timestamp: string, body: string | Buffer): string {
  const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64');
  return createHmac('sha256', key).update(`${id}.${timestamp}.`).update(body).digest('base64');
}

export function verifyWebhook(secret: string, headers: WebhookHeaders, body: Buffer, nowMs: number, toleranceSec = 300): boolean {
  if (!headers.id || !headers.timestamp || !headers.signature) return false;
  const ts = Number(headers.timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs / 1000 - ts) > toleranceSec) return false;
  const expected = signWebhook(secret, headers.id, headers.timestamp, body);
  return headers.signature.split(' ').some((part) => {
    const [version, sig] = part.split(',');
    return version === 'v1' && typeof sig === 'string' && safeEqual(sig, expected);
  });
}
