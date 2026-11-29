import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestApp, PASSWORD, type TestApp } from './helpers.ts';

// Turnstile: kayıt, giriş ve şifre sıfırlama isteğinde sunucu tarafı doğrulama;
// üretimde API'ye yalnızca Cloudflare kenarından erişim.
describe('İnsan doğrulaması (Turnstile)', () => {
  let app: TestApp;
  const seen: Array<{ response: string | null; remoteip: string | null }> = [];
  const fakeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('turnstile/v0/siteverify')) {
      const form = new URLSearchParams(String(init?.body));
      seen.push({ response: form.get('response'), remoteip: form.get('remoteip') });
      assert.equal(form.get('secret'), 'ts-secret');
      return new Response(JSON.stringify({ success: form.get('response') === 'iyi-belirtec' }), { headers: { 'Content-Type': 'application/json' } });
    }
    throw new Error(`beklenmeyen istek: ${url}`);
  }) as typeof fetch;

  before(async () => {
    app = await startTestApp({ TURNSTILE_SECRET_KEY: 'ts-secret' }, { fetch: fakeFetch });
  });
  after(async () => app.close());

  const reg = (email: string, token?: string) => ({ email, password: PASSWORD, displayName: 'Kar Tanesi', acceptTerms: true, ageConfirmed: true, ...(token ? { turnstileToken: token } : {}) });

  test('kayıt belirteçsiz ya da geçersiz belirteçle reddedilir; geçerliyle açılır', async () => {
    const c = app.client();
    const none = await c.post('/api/v1/auth/register', reg('ts-1@ornek.com'));
    assert.equal(none.status, 400);
    assert.equal(none.json.error.code, 'TURNSTILE_REQUIRED');
    const bad = await c.post('/api/v1/auth/register', reg('ts-1@ornek.com', 'kotu-belirtec'));
    assert.equal(bad.status, 403);
    assert.equal(bad.json.error.code, 'TURNSTILE_FAILED');
    assert.doesNotMatch(bad.json.error.message, /turnstile|token|robot/i);
    const ok = await c.post('/api/v1/auth/register', reg('ts-1@ornek.com', 'iyi-belirtec'));
    assert.equal(ok.status, 201);
    assert.equal(seen.at(-1)?.remoteip, '127.0.0.1');
  });

  test('giriş de doğrulama ister', async () => {
    const c = app.client();
    await c.post('/api/v1/auth/logout');
    const none = await c.post('/api/v1/auth/login', { email: 'ts-1@ornek.com', password: PASSWORD });
    assert.equal(none.json.error.code, 'TURNSTILE_REQUIRED');
    const ok = await c.post('/api/v1/auth/login', { email: 'ts-1@ornek.com', password: PASSWORD, turnstileToken: 'iyi-belirtec' });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.user.email, 'ts-1@ornek.com');
  });

  test('şifre sıfırlama isteği doğrulamasız gönderilmez', async () => {
    const c = app.client();
    const none = await c.post('/api/v1/auth/forgot-password', { email: 'ts-1@ornek.com' });
    assert.equal(none.status, 400);
    const ok = await c.post('/api/v1/auth/forgot-password', { email: 'ts-1@ornek.com', turnstileToken: 'iyi-belirtec' });
    assert.equal(ok.status, 202);
  });
});

describe('Yalnızca kenardan erişim', () => {
  let app: TestApp;
  before(async () => {
    app = await startTestApp({ TRUST_PROXY: 'edge', EDGE_SHARED_SECRET: 'kenar-gizli-anahtar-1234567890' });
  });
  after(async () => app.close());

  test('kenar başlığı olmayan API istekleri reddedilir; sağlık yoklaması açıktır', async () => {
    const c = app.client();
    const direct = await c.get('/api/v1/session');
    assert.equal(direct.status, 403);
    assert.equal(direct.json.error.code, 'EDGE_REQUIRED');
    const wrong = await c.req('GET', '/api/v1/session', undefined, { 'X-Edge-Auth': 'yanlis' });
    assert.equal(wrong.status, 403);
    const viaEdge = await c.req('GET', '/api/v1/session', undefined, { 'X-Edge-Auth': 'kenar-gizli-anahtar-1234567890', 'X-Client-IP': '198.51.100.4' });
    assert.equal(viaEdge.status, 200);
    const health = await c.get('/api/v1/health/live');
    assert.equal(health.status, 200);
  });
});
