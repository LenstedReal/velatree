// Formlar için insan doğrulaması (giriş, kayıt, şifre sıfırlama).
// Görünür kutu olarak çalışır; belirteç tek kullanımlıktır, her gönderimden sonra reset() ile yenilenir.
import { useCallback, useEffect, useRef, useState } from 'react';
import { PUBLIC } from '../lib/core.tsx';
import { loadTurnstile, turnstileOptions } from '../lib/turnstile.ts';

export function useHumanCheck(action: string, active = true) {
  const enabled = Boolean(PUBLIC.TURNSTILE_SITE_KEY) && active;
  const box = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const token = useRef('');
  const waiters = useRef<Array<(t: string) => void>>([]);
  const [state, setState] = useState<'idle' | 'interactive' | 'failed'>('idle');

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    loadTurnstile()
      .then((ts) => {
        if (!alive || !box.current) return;
        widgetId.current = ts.render(box.current, {
          ...turnstileOptions(PUBLIC.TURNSTILE_SITE_KEY, action, box.current),
          callback: (t: string) => { token.current = t; setState('idle'); for (const w of waiters.current.splice(0)) w(t); },
          'expired-callback': () => { token.current = ''; },
          'error-callback': () => { token.current = ''; },
          'before-interactive-callback': () => setState('interactive'),
          'after-interactive-callback': () => setState('idle'),
          'unsupported-callback': () => setState('failed'),
        });
      })
      .catch(() => { if (alive) setState('failed'); });
    return () => {
      alive = false;
      if (widgetId.current) window.turnstile?.remove(widgetId.current);
      widgetId.current = null;
    };
  }, [enabled, action]);

  /** Belirteç hazırsa hemen, değilse gelene kadar (en çok 20 sn) bekler. */
  const getToken = useCallback((): Promise<string | undefined> => {
    if (!enabled) return Promise.resolve(undefined);
    if (token.current) return Promise.resolve(token.current);
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(undefined), 20_000);
      waiters.current.push((t) => { clearTimeout(timer); resolve(t); });
    });
  }, [enabled]);

  const reset = useCallback(() => {
    token.current = '';
    if (widgetId.current) window.turnstile?.reset(widgetId.current);
  }, []);

  const widget = enabled ? (
    <div className="human-check" data-state={state}>
      {state === 'interactive' && <p className="human-check__note">Kutucuğa dokun, hemen devam edelim.</p>}
      {state === 'failed' && <p className="human-check__note human-check__note--warn">Kısa kontrol yüklenemedi. Sayfayı yenileyip tekrar dener misin?</p>}
      <div ref={box} className="human-check__box" />
    </div>
  ) : null;

  /** Gönderilecek gövdeye belirteci ekler (yoksa hiç eklemez). */
  const withToken = useCallback(async <T extends object>(body: T): Promise<T & { turnstileToken?: string }> => {
    const t = await getToken();
    return t ? { ...body, turnstileToken: t } : body;
  }, [getToken]);

  return { widget, getToken, withToken, reset };
}
