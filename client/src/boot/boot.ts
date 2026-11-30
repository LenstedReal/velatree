// Açılış ekranı: HTML ile birlikte gelir ve hiç beklemeden görünür.
// Arkada üç iş yapar: sezonu öğrenir, gerekiyorsa kısa insan doğrulamasını (Turnstile) yapar ve
// API sunucusunu uyandırır. Ziyaretçi yalnızca ışıkları ve sade cümleleri görür; teknik ayrıntı yok.
// Uygulama hazır olunca ağaç parlar ve ekran yumuşakça kaybolur. Atlanamaz.
import { createLightTree } from '../visual/lightTree.ts';
import { passGate } from '../lib/turnstile.ts';

import type { SeasonInfo } from '../../../shared/types.ts';

interface Health { status: string; db?: string; serverTime?: number; version?: string; season?: SeasonInfo & { serverTime?: number } }

declare const __PUBLIC__: { TURNSTILE_SITE_KEY: string };
declare global {
  interface Window {
    __BOOT__: {
      server: Promise<Health>;
      appReady(): void;
      fail(message: string): void;
      startedAt: number;
    };
  }
}

const MIN_VISIBLE_MS = 1900;
const SLOW_MS = 25_000;
const SOFT_LIMIT_MS = 95_000;
const DAY = 86_400_000;

(function boot() {
  const root = document.getElementById('boot') as HTMLElement;
  const canvas = document.getElementById('boot-canvas') as HTMLCanvasElement;
  const bar = document.getElementById('boot-bar') as HTMLElement;
  const lineEl = document.getElementById('boot-line') as HTMLElement;
  const countEl = document.getElementById('boot-count') as HTMLElement;
  const checkEl = document.getElementById('boot-check') as HTMLElement;
  const widgetEl = document.getElementById('boot-widget') as HTMLElement;
  const checkText = document.getElementById('boot-check-text') as HTMLElement;
  const errorEl = document.getElementById('boot-error') as HTMLElement;
  const retry = document.getElementById('boot-retry') as HTMLButtonElement;
  const startedAt = performance.now();
  const sitekey = __PUBLIC__.TURNSTILE_SITE_KEY;
  const tree = createLightTree({ canvas, intro: true, progress: 0.06, density: 0.85 });

  // İlerleme yalnızca çubuk ve ağaçtaki ışık olarak görünür
  const steps = { season: { weight: 0.1, done: false }, gate: { weight: 0.15, done: false }, server: { weight: 0.5, done: false }, app: { weight: 0.25, done: false } };
  function sync() {
    const p = Object.values(steps).reduce((s, x) => s + (x.done ? x.weight : 0), 0);
    bar.style.transform = `scaleX(${p.toFixed(3)})`;
    bar.parentElement?.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    tree.setProgress(Math.max(0.06, p));
  }

  // ── Cümleler: sıcak, sade, her yaşa uygun ──
  const lines = ['Işıklar yanıyor…', 'Süsler dallara asılıyor…', 'Kar taneleri yerini buluyor…', 'Mektuplar zarflarına giriyor…', 'Yıldız tepeye yerleşiyor…'];
  let lineIndex = 0;
  let lineLocked = false;
  function say(text: string, lock = false) {
    lineLocked = lock;
    if (lineEl.textContent === text) return;
    lineEl.classList.add('is-fading');
    setTimeout(() => { lineEl.textContent = text; lineEl.classList.remove('is-fading'); }, 260);
  }
  const lineTimer = setInterval(() => {
    if (lineLocked) return;
    const waited = performance.now() - startedAt;
    if (waited > SLOW_MS && !steps.server.done) { say(waited > 60_000 ? 'Neredeyse hazır…' : 'İlk açılış biraz sürebilir; ağaç kış uykusundan uyanıyor.'); return; }
    lineIndex = (lineIndex + 1) % lines.length;
    say(lines[lineIndex] as string);
  }, 3600);

  // Doğrulama kutusu ya da uyarı açıkken alttaki yasal bağlantılar gizlenir: telefonda "Yeniden dene"nin üstüne biniyordu
  function showError(message: string) {
    root.classList.add('boot--busy');
    errorEl.hidden = false;
    (errorEl.querySelector('[data-msg]') as HTMLElement).textContent = message;
  }
  retry.addEventListener('click', () => location.reload());

  // ── Giriş kapısı (Turnstile): sunucu uyanırken aynı anda yapılır. Doğrulama kutusu görünür;
  //    geçen ziyaretçi 12 saat boyunca açılışta yeniden sorulmaz (imzalı çerez). ──
  let gateStarted = false;
  let resolveGate!: () => void;
  const gate = new Promise<void>((r) => (resolveGate = r));
  function startGate() {
    if (gateStarted) return;
    gateStarted = true;
    if (!sitekey) { showError('Kısa bir bakım yapıyoruz. Birazdan tekrar dener misin?'); return; }
    root.classList.add('boot--busy');
    checkEl.classList.add('is-on');
    say('Kısa bir güvenlik kontrolü…', true);
    passGate(widgetEl, sitekey, {
      interactive(on) {
        if (on) checkText.textContent = 'Kutucuğa dokun, hemen devam edelim.';
      },
    })
      .then(() => {
        checkText.textContent = 'Teşekkürler, devam ediyoruz ✓';
        // "Başarılı!" kısa bir an görünsün, sonra açılış sürer
        setTimeout(() => {
          checkEl.classList.remove('is-on');
          lineLocked = false;
          steps.gate.done = true;
          sync();
          resolveGate();
        }, 800);
      })
      .catch(() => {
        checkEl.classList.remove('is-on');
        showError('Kısa kontrol yüklenemedi. İnternetini kontrol edip yeniden dener misin?');
      });
  }

  // ── Sunucuyu uyandır ──
  let resolveServer!: (h: Health) => void;
  const server = new Promise<Health>((r) => (resolveServer = r));
  let attempt = 0;
  let warned = false;
  async function poll() {
    try {
      const res = await fetch('/api/v1/health/ready', { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(25_000), headers: { Accept: 'application/json' } });
      if (res.headers.get('X-Gate') === 'required') startGate();
      if (res.ok) {
        const health = (await res.json()) as Health;
        steps.server.done = true;
        sync();
        resolveServer(health);
        return;
      }
    } catch {
      /* uyanırken bağlantı düşebilir; yeniden deneriz */
    }
    attempt++;
    if (performance.now() - startedAt > SOFT_LIMIT_MS && !warned) {
      warned = true;
      showError('Bağlantı biraz yavaş görünüyor. Beklemeye devam ediyoruz; istersen yeniden deneyebilirsin.');
    }
    setTimeout(poll, Math.min(1000 * attempt, 4000));
  }

  // Uygulama oturumu ancak sunucu hazır ve (gerekiyorsa) kapıdan geçilmişken ister
  const appServer = server.then((h) => (gateStarted ? gate.then(() => h) : h));

  // ── Bitiş: hepsi hazır olunca ağaç parlar ──
  let appReady = false;
  let finished = false;
  function maybeFinish() {
    if (finished || !appReady || !steps.server.done || (gateStarted && !steps.gate.done)) return;
    finished = true;
    steps.app.done = true;
    steps.gate.done = true;
    sync();
    say('Hazır!', true);
    const wait = Math.max(0, MIN_VISIBLE_MS - (performance.now() - startedAt));
    setTimeout(() => {
      tree.ignite();
      root.classList.add('boot--ignite');
      setTimeout(() => {
        root.classList.add('boot--leave');
        document.documentElement.classList.remove('is-booting');
        setTimeout(() => {
          tree.destroy();
          clearInterval(lineTimer);
          root.remove();
          window.dispatchEvent(new Event('boot:done'));
        }, 900);
      }, 650);
    }, wait);
  }

  window.__BOOT__ = {
    server: appServer,
    startedAt,
    appReady() {
      appReady = true;
      maybeFinish();
    },
    fail(message: string) {
      showError(message);
    },
  };
  server.then(() => { if (!gateStarted) steps.gate.done = true; sync(); maybeFinish(); });
  gate.then(() => maybeFinish());

  // ── Sezon (kenarda yanıtlanır, sunucuyu uyandırmaz) ──
  const accountPath = /^\/(login|forgot-password|reset-password|settings)$/.test(location.pathname);
  sync();
  fetch('/api/v1/season', { cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((season: (SeasonInfo & { serverTime?: number }) | null) => {
      steps.season.done = true;
      sync();
      if (season) {
        const now = season.serverTime ?? Date.now();
        if (season.phase === 'open') {
          const days = Math.ceil((Date.parse(season.unlockAt) - now) / DAY);
          countEl.textContent = days > 1 ? `Yılbaşına ${days} gün` : 'Yılbaşı bu gece';
        } else if (season.phase === 'reveal') {
          countEl.textContent = 'Mektuplar açıldı';
        } else {
          countEl.textContent = `Yeni sezona ${Math.max(1, Math.ceil((Date.parse(season.nextOpensAt) - now) / DAY))} gün`;
        }
        countEl.hidden = false;
      }
      if (season?.phase === 'closed' && !accountPath) {
        say('Ağaçlar dinleniyor.', true);
        steps.server.done = true;
        steps.gate.done = true;
        sync();
        resolveServer({ status: 'closed', season });
        return;
      }
      poll();
    });

  setTimeout(() => {
    if (!appReady && steps.server.done) showError('Sayfa tam yüklenemedi. İnternetini kontrol edip yeniden dener misin?');
  }, 45_000);
})();
