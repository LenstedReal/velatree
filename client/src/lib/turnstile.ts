// Cloudflare Turnstile: tek seferlik yükleyici ve ortak seçenekler.
// Hem yükleme ekranı (satır içi betik) hem uygulama aynı kodu kullanır.
export interface TurnstileApi {
  render(el: HTMLElement, opts: Record<string, unknown>): string;
  reset(id?: string): void;
  remove(id: string): void;
}
declare global {
  interface Window { turnstile?: TurnstileApi; __vgtTurnstile?: Promise<TurnstileApi> }
}

const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

export function loadTurnstile(timeoutMs = 15_000): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  window.__vgtTurnstile ??= new Promise<TurnstileApi>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = SRC;
    s.async = true;
    s.dataset.turnstile = '1';
    const timer = setTimeout(() => reject(new Error('turnstile_timeout')), timeoutMs);
    s.onload = () => { clearTimeout(timer); if (window.turnstile) resolve(window.turnstile); else reject(new Error('turnstile_missing')); };
    s.onerror = () => { clearTimeout(timer); reject(new Error('turnstile_blocked')); };
    document.head.appendChild(s);
  }).catch((err) => {
    window.__vgtTurnstile = undefined;
    document.querySelector('script[data-turnstile]')?.remove();
    throw err;
  });
  return window.__vgtTurnstile;
}

/** Görünür doğrulama kutusu: Cloudflare çoğu ziyaretçiyi kendiliğinden doğrular ("Başarılı!"), gerekirse tek dokunuş ister.
 *  Dar yerlerde (300 pikselden ince) kompakt boyut kullanılır ki kutu taşmasın. */
export const turnstileOptions = (sitekey: string, action: string, el?: HTMLElement | null) => ({
  sitekey,
  action,
  theme: 'dark',
  language: 'tr',
  appearance: 'always',
  size: el && el.clientWidth > 0 && el.clientWidth < 300 ? 'compact' : 'flexible',
  retry: 'auto',
  'refresh-expired': 'auto',
});

/** Giriş kapısından geçer: Turnstile belirtecini kenara verir, kenar 12 saatlik imzalı çerez döner. */
export async function passGate(
  container: HTMLElement,
  sitekey: string,
  hooks: { interactive?(on: boolean): void } = {},
): Promise<void> {
  const ts = await loadTurnstile();
  const token = await new Promise<string>((resolve, reject) => {
    let errors = 0;
    const id = ts.render(container, {
      ...turnstileOptions(sitekey, 'enter', container),
      callback: (t: string) => { hooks.interactive?.(false); resolve(t); },
      'before-interactive-callback': () => hooks.interactive?.(true),
      'error-callback': () => { if (++errors >= 4) reject(new Error('turnstile_error')); },
      'unsupported-callback': () => reject(new Error('turnstile_unsupported')),
      'timeout-callback': () => ts.reset(id),
    });
  });
  const res = await fetch('/api/v1/gate', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ token }),
  });
  if (res.status !== 204) throw new Error('gate_failed');
}
