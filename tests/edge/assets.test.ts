// Varlık Worker'ı (assets.lenstedreal.xyz): Oracle kurulmamışken ya da kaynak erişilemezken çökmez.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../edge/cloudflare/assets-worker.js';

function setup(fetchImpl: () => Promise<Response>, cached: boolean) {
  const realFetch = globalThis.fetch;
  const realCaches = (globalThis as { caches?: unknown }).caches;
  const calls = { fetch: 0, match: 0, put: 0 };
  globalThis.fetch = (async () => { calls.fetch++; return fetchImpl(); }) as typeof fetch;
  (globalThis as { caches?: unknown }).caches = {
    default: {
      match: async () => { calls.match++; return cached ? new Response('eski', { status: 200 }) : undefined; },
      put: async () => { calls.put++; },
    },
  };
  return { calls, restore: () => { globalThis.fetch = realFetch; (globalThis as { caches?: unknown }).caches = realCaches; } };
}
const ctx = { waitUntil: () => {} };
const req = () => new Request('https://assets.lenstedreal.xyz/models/scenes/aurora.glb');

describe('varlık Worker\'ı', () => {
  test('ORACLE_PAR_PREFIX yokken 404 + CORS; önbelleğe ve kaynağa hiç gitmez', async () => {
    const m = setup(async () => new Response('x'), true);
    try {
      const res = await worker.fetch(req(), { ALLOWED_ORIGIN: 'https://velatree.lenstedreal.xyz' }, ctx);
      assert.equal(res.status, 404);
      assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://velatree.lenstedreal.xyz');
      assert.deepEqual(m.calls, { fetch: 0, match: 0, put: 0 });
    } finally { m.restore(); }
  });

  test('kaynak isteği hata atarsa 502 + CORS; önbelleğe yazmaz', async () => {
    const m = setup(async () => { throw new TypeError('ağ hatası'); }, false);
    try {
      const res = await worker.fetch(req(), { ORACLE_PAR_PREFIX: 'https://example.invalid/p/x/o/' }, ctx);
      assert.equal(res.status, 502);
      assert.equal(res.headers.get('Access-Control-Allow-Origin'), 'https://velatree.lenstedreal.xyz');
      assert.equal(m.calls.fetch, 1);
      assert.equal(m.calls.put, 0);
    } finally { m.restore(); }
  });
});
