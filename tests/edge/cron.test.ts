// 1 Ocak zamanlayıcısı (Cloudflare Worker): uyuyan sunucuyu uyandırır, işi tetikler, sunucu hatasında yeniden dener.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { notifyUnlock } from '../../edge/cloudflare/assets-worker.js';

function withFetch(handler: (path: string, init?: RequestInit) => Response) {
  const real = globalThis.fetch;
  const log = console.log;
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => handler(new URL(String(url)).pathname, init)) as typeof fetch;
  console.log = () => {};
  return () => { globalThis.fetch = real; console.log = log; };
}

describe('1 Ocak zamanlayıcısı (Worker)', () => {
  test('sunucu hazır olana kadar yoklanır, sonra iş tetiklenir; 5xx yanıtı yeniden denenir', async () => {
    let health = 0;
    let notify = 0;
    const restore = withFetch((path, init) => {
      if (path === '/api/v1/health/ready') return new Response('{}', { status: ++health < 3 ? 503 : 200 });
      if (path === '/api/v1/internal/notify-unlock') {
        assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer gizli-anahtar');
        return new Response('{}', { status: ++notify < 2 ? 502 : 200 });
      }
      return new Response(null, { status: 404 });
    });
    try {
      assert.equal(await notifyUnlock('https://site.example', 'gizli-anahtar', { waitMs: 1, wakeWaitMs: 1 }), 200);
      assert.equal(health, 3, 'sunucu uyanana kadar yoklandı');
      assert.equal(notify, 2, '502 sonrası bir kez daha denendi');
    } finally {
      restore();
    }
  });

  test('4xx yanıtı (ör. mühürler henüz açılmadı) yeniden denenmez', async () => {
    let notify = 0;
    const restore = withFetch((path) => {
      if (path !== '/api/v1/internal/notify-unlock') return new Response('{}', { status: 200 });
      notify++;
      return new Response('{}', { status: 409 });
    });
    try {
      assert.equal(await notifyUnlock('https://site.example', 'x', { waitMs: 1, wakeWaitMs: 1 }), 409);
      assert.equal(notify, 1);
    } finally {
      restore();
    }
  });
});
