// Cloudflare Turnstile doğrulaması (sunucu tarafı). Kayıt, giriş ve şifre sıfırlama isteğinde kullanılır
// (siteye girişteki kontrolü Cloudflare kenarı yapar). TURNSTILE_SECRET_KEY tanımlı değilse (yerel geliştirme, testler) atlanır.
// Belirteçler tek kullanımlıktır; istemci her denemeden sonra yeni belirteç alır.
import type { Deps } from '../deps.ts';
import { fail } from './kit.ts';

const SITEVERIFY = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export async function requireHuman(deps: Deps, token: string | undefined, ip: string): Promise<void> {
  const secret = deps.config.turnstile.secret;
  if (!secret) return;
  if (!token) throw fail.badRequest('TURNSTILE_REQUIRED', 'Devam etmek için kısa kontrolü tamamla.');
  const res = await deps
    .fetch(SITEVERIFY, {
      method: 'POST',
      body: new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(8000),
    })
    .catch(() => null);
  const out = (res ? await res.json().catch(() => null) : null) as { success?: boolean; 'error-codes'?: string[] } | null;
  if (out?.success) return;
  deps.log.warn('turnstile_failed', { codes: out?.['error-codes'] ?? ['unreachable'] });
  throw fail.forbidden('TURNSTILE_FAILED', 'Kısa kontrol tamamlanamadı. Bir kez daha dener misin?');
}
