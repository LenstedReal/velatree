// Yükleme ekranı: HTML ile birlikte gelir (Cloudflare Pages'ten, hiç uyumaz).
// Görevi: Render API'sini uyandırmak, gerçek ilerlemeyi göstermek ve
// uygulama hazır olunca sinematik bir geçişle kaybolmak. Atlanamaz.
import { createLightTree } from '../visual/lightTree.ts';

import type { SeasonInfo } from '../../../shared/types.ts';

interface Health { status: string; db?: string; serverTime?: number; version?: string; season?: SeasonInfo & { serverTime?: number } }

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
const SOFT_LIMIT_MS = 95_000;

(function boot() {
  const root = document.getElementById('boot') as HTMLElement;
  const canvas = document.getElementById('boot-canvas') as HTMLCanvasElement;
  const bar = document.getElementById('boot-bar') as HTMLElement;
  const elapsedEl = document.getElementById('boot-elapsed') as HTMLElement;
  const tipEl = document.getElementById('boot-tip') as HTMLElement;
  const errorEl = document.getElementById('boot-error') as HTMLElement;
  const retry = document.getElementById('boot-retry') as HTMLButtonElement;
  const startedAt = performance.now();
  const tree = createLightTree({ canvas, intro: true, progress: 0.06, density: 0.85 });

  const steps: Record<string, { weight: number; done: boolean }> = { edge: { weight: 0.1, done: true }, server: { weight: 0.5, done: false }, data: { weight: 0.25, done: false }, app: { weight: 0.15, done: false } };

  function setStep(id: string, state: 'wait' | 'run' | 'ok' | 'err', detail?: string) {
    const row = document.querySelector(`[data-step="${id}"]`);
    if (!row) return;
    row.setAttribute('data-state', state);
    if (detail) (row.querySelector('[data-detail]') as HTMLElement).textContent = detail;
  }

  function sync() {
    const p = Object.values(steps).reduce((s, x) => s + (x.done ? x.weight : 0), 0);
    bar.style.transform = `scaleX(${p.toFixed(3)})`;
    bar.parentElement?.setAttribute('aria-valuenow', String(Math.round(p * 100)));
    tree.setProgress(Math.max(0.06, p));
  }

  const tips = [
    'Mektuplar 1 Ocak 00:00’da, sunucu saatiyle açılır.',
    'Saatini ileri almak işe yaramaz — kilit sunucuda.',
    'Mesajlar veritabanında şifreli saklanır.',
    'Ağacını bağlantıyla paylaş; süsleri sevdiklerin assın.',
    'Sunucumuz kış uykusundan uyanıyor; ilk açılış biraz sürebilir.',
  ];
  let tipIndex = 0;
  const tipTimer = setInterval(() => {
    tipIndex = (tipIndex + 1) % tips.length;
    tipEl.textContent = tips[tipIndex] as string;
  }, 4200);
  const clock = setInterval(() => {
    const s = Math.floor((performance.now() - startedAt) / 1000);
    elapsedEl.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }, 250);

  let resolveServer!: (h: Health) => void;
  const server = new Promise<Health>((r) => (resolveServer = r));
  let attempt = 0;
  let gaveUp = false;

  async function poll() {
    setStep('server', 'run', attempt === 0 ? 'Bağlanılıyor…' : `Uyanıyor · deneme ${attempt + 1}`);
    try {
      const res = await fetch('/api/v1/health/ready', { cache: 'no-store', signal: AbortSignal.timeout(25_000), headers: { Accept: 'application/json' } });
      if (res.ok) {
        const health = (await res.json()) as Health;
        steps.server.done = true;
        setStep('server', 'ok', `Hazır · ${Math.round((performance.now() - startedAt) / 100) / 10} sn`);
        sync();
        resolveServer(health);
        return;
      }
      if (res.status === 503) setStep('server', 'run', 'Veritabanına bağlanıyor…');
    } catch {
      /* uyanırken bağlantı düşebilir; yeniden deneriz */
    }
    attempt++;
    if (performance.now() - startedAt > SOFT_LIMIT_MS && !gaveUp) {
      gaveUp = true;
      errorEl.hidden = false;
      setStep('server', 'err', 'Yanıt yok');
    }
    setTimeout(poll, Math.min(1000 * attempt, 4000));
  }

  let appReady = false;
  let finished = false;
  function maybeFinish() {
    if (finished || !appReady || !steps.server.done) return;
    finished = true;
    steps.data.done = true;
    steps.app.done = true;
    setStep('data', 'ok', 'Oturum ve sezon bilgisi alındı');
    setStep('app', 'ok', 'Arayüz hazır');
    sync();
    const wait = Math.max(0, MIN_VISIBLE_MS - (performance.now() - startedAt));
    setTimeout(() => {
      tree.ignite();
      root.classList.add('boot--ignite');
      setTimeout(() => {
        root.classList.add('boot--leave');
        document.documentElement.classList.remove('is-booting');
        setTimeout(() => {
          tree.destroy();
          clearInterval(tipTimer);
          clearInterval(clock);
          root.remove();
          window.dispatchEvent(new Event('boot:done'));
        }, 900);
      }, 650);
    }, wait);
  }

  retry.addEventListener('click', () => location.reload());

  window.__BOOT__ = {
    server,
    startedAt,
    appReady() {
      appReady = true;
      maybeFinish();
    },
    fail(message: string) {
      errorEl.hidden = false;
      (errorEl.querySelector('[data-msg]') as HTMLElement).textContent = message;
    },
  };
  server.then(() => {
    setStep('data', 'run', 'Oturum yükleniyor…');
    maybeFinish();
  });

  setStep('edge', 'run', 'Sezon takvimi okunuyor…');
  setStep('app', 'run', 'Arayüz indiriliyor…');
  sync();
  // 1) Sezon bilgisi kenarda (Cloudflare) yanıtlanır; Render'ı uyandırmaz.
  // 2) Sezon kapalıysa sunucu hiç uyandırılmaz; site "dinleniyor" sayfasını gösterir.
  const accountPath = /^\/(login|forgot-password|reset-password|settings)$/.test(location.pathname);
  fetch('/api/v1/season', { cache: 'no-store', headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(8000) })
    .then((r) => (r.ok ? r.json() : null))
    .catch(() => null)
    .then((season: (SeasonInfo & { serverTime?: number }) | null) => {
      setStep('edge', 'ok', season ? `Sezon ${season.id} · ${season.phase === 'open' ? 'açık' : season.phase === 'reveal' ? 'mühürler açık' : 'kapalı'}` : 'Cloudflare kenar sunucusu');
      const label = document.getElementById('boot-season');
      if (season && label) label.textContent = `TREE · SEZON ${season.id}`;
      if (season?.phase === 'closed' && !accountPath) {
        steps.server.done = true;
        setStep('server', 'ok', 'Sezon kapalı · sunucu dinleniyor');
        tipEl.textContent = 'Yeni sezon 24 Kasım’da açılıyor.';
        sync();
        resolveServer({ status: 'closed', season });
        return;
      }
      poll();
    });

  setTimeout(() => {
    if (!appReady && steps.server.done) window.__BOOT__.fail('Arayüz yüklenemedi. Bağlantını kontrol edip yeniden dene.');
  }, 45_000);
})();
