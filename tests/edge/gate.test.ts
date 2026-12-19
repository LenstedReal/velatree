import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { onRequest, signGate, gateValid, GATE_COOKIE } from '../../functions/api/[[path]].ts';
import worker from '../../edge/site/worker.ts';

// Kenar kapısı: sezon, Turnstile giriş kapısı, Render'a aktarım ve site Worker yönlendirmesi.
const SECRET = 'test-turnstile-secret';
const ORIGIN = 'https://velatree-api.example';
const openEnv = (extra: Record<string, string> = {}) => ({
  RENDER_API_ORIGIN: ORIGIN,
  EDGE_SHARED_SECRET: 'edge-secret',
  SEASON_OVERRIDE_OPENS_AT: new Date(Date.now() - 86_400_000).toISOString(),
  SEASON_OVERRIDE_UNLOCK_AT: new Date(Date.now() + 20 * 86_400_000).toISOString(),
  SEASON_OVERRIDE_CLOSES_AT: new Date(Date.now() + 50 * 86_400_000).toISOString(),
  ...extra,
});
const req = (path: string, init: RequestInit = {}) => new Request(`https://velatree.lenstedreal.xyz${path}`, { ...init, headers: { 'CF-Connecting-IP': '203.0.113.7', ...(init.headers as Record<string, string> | undefined) } });

type Call = { url: string; init?: RequestInit };
let calls: Call[] = [];
let siteverify = true;
const realFetch = globalThis.fetch;
beforeEach(() => {
  calls = [];
  siteverify = true;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    calls.push({ url, init });
    if (url.startsWith('https://challenges.cloudflare.com/')) return new Response(JSON.stringify({ success: siteverify }), { headers: { 'Content-Type': 'application/json' } });
    return new Response(JSON.stringify({ ok: true, path: new URL(url).pathname }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('Kenar kapısı', () => {
  test('sezon bilgisi kenarda yanıtlanır, Render’a gidilmez', async () => {
    const res = await onRequest({ request: req('/api/v1/season'), env: openEnv({ TURNSTILE_SECRET_KEY: SECRET }) });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.edge, true);
    assert.equal(body.phase, 'open');
    assert.equal(calls.length, 0);
  });

  test('kapı kapalıyken (gizli yok) istekler doğrudan aktarılır, kapı çerezi sunucuya taşınmaz', async () => {
    const res = await onRequest({ request: req('/api/v1/session', { headers: { Cookie: `vgt_sid=abc; ${GATE_COOKIE}=x` } }), env: openEnv() });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('X-Gate'), null);
    const sent = new Headers(calls[0]?.init?.headers);
    assert.equal(calls[0]?.url, `${ORIGIN}/api/v1/session`);
    assert.equal(sent.get('X-Edge-Auth'), 'edge-secret');
    assert.equal(sent.get('X-Client-IP'), '203.0.113.7');
    assert.equal(sent.get('X-Client-Country'), '', 'Cloudflare ülkesi yoksa boş gider');
    assert.equal(sent.get('Cookie'), 'vgt_sid=abc');
  });

  test('kapı açıkken çerezsiz API isteği Render’a ulaşmadan 403 GATE_REQUIRED döner', async () => {
    const res = await onRequest({ request: req('/api/v1/session'), env: openEnv({ TURNSTILE_SECRET_KEY: SECRET }) });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('X-Gate'), 'required');
    assert.equal((await res.json()).error.code, 'GATE_REQUIRED');
    assert.equal(calls.length, 0);
  });

  test('Cloudflare doğrulamalı arama ve reklam tarayıcıları yalnızca okuma isteklerinde kapıdan muaftır', async () => {
    const env = openEnv({ TURNSTILE_SECRET_KEY: SECRET });
    const crawl = (path: string, category: string, init: RequestInit = {}) => {
      const r = req(path, init);
      Object.defineProperty(r, 'cf', { value: { verifiedBotCategory: category } });
      return r;
    };
    const ok = await onRequest({ request: crawl('/api/v1/session', 'Search Engine Crawler'), env });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('X-Gate'), null, 'tarayıcıya kapı gösterilmez');
    assert.equal(ok.headers.get('X-Robots-Tag'), 'noindex', 'API yanıtları dizinlenmez');
    assert.equal((await onRequest({ request: crawl('/api/v1/trees/discover', 'Advertising & Marketing'), env })).status, 200);
    const before = calls.length;
    assert.equal((await onRequest({ request: crawl('/api/v1/auth/login', 'Search Engine Crawler', { method: 'POST', body: '{}' }), env })).status, 403, 'yazma istekleri muaf değil');
    assert.equal((await onRequest({ request: crawl('/api/v1/session', 'AI Crawler'), env })).status, 403, 'diğer bot türleri muaf değil');
    assert.equal((await onRequest({ request: req('/api/v1/session', { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' } }), env })).status, 403, 'kullanıcı ajanı taklidi yetmez');
    assert.equal(calls.length, before, "reddedilenler Render'a ulaşmaz");
  });

  test('sağlık yoklaması kapıdan muaftır ve kapı durumunu başlıkla bildirir', async () => {
    const res = await onRequest({ request: req('/api/v1/health/ready'), env: openEnv({ TURNSTILE_SECRET_KEY: SECRET }) });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('X-Gate'), 'required');
  });

  test('Turnstile doğrulanınca imzalı çerez verilir; çerezle istekler geçer', async () => {
    const env = openEnv({ TURNSTILE_SECRET_KEY: SECRET });
    const gate = await onRequest({ request: req('/api/v1/gate', { method: 'POST', body: JSON.stringify({ token: 'tok' }), headers: { 'Content-Type': 'application/json' } }), env });
    assert.equal(gate.status, 204);
    const setCookie = gate.headers.get('Set-Cookie') ?? '';
    assert.match(setCookie, /^vgt_gate=v1\.\d+\.[\w-]+; Path=\/api; Max-Age=43200; HttpOnly; Secure; SameSite=Lax$/);
    const verify = calls.find((c) => c.url.includes('siteverify'));
    const form = new URLSearchParams(String(verify?.init?.body));
    assert.equal(form.get('secret'), SECRET);
    assert.equal(form.get('response'), 'tok');
    assert.equal(form.get('remoteip'), '203.0.113.7');

    const cookie = setCookie.split(';')[0] as string;
    const res = await onRequest({ request: req('/api/v1/session', { headers: { Cookie: `vgt_sid=s1; ${cookie}` } }), env });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('X-Gate'), 'ok');
    assert.equal(new Headers(calls.at(-1)?.init?.headers).get('Cookie'), 'vgt_sid=s1');
  });

  test('Turnstile başarısızsa çerez verilmez', async () => {
    siteverify = false;
    const res = await onRequest({ request: req('/api/v1/gate', { method: 'POST', body: JSON.stringify({ token: 'kotu' }) }), env: openEnv({ TURNSTILE_SECRET_KEY: SECRET }) });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('Set-Cookie'), null);
    assert.equal((await res.json()).error.code, 'GATE_FAILED');
    const empty = await onRequest({ request: req('/api/v1/gate', { method: 'POST', body: '{}' }), env: openEnv({ TURNSTILE_SECRET_KEY: SECRET }) });
    assert.equal(empty.status, 403);
  });

  test('süresi dolmuş, başka anahtarla imzalanmış ya da kurcalanmış çerez geçersizdir', async () => {
    const now = Date.now();
    const good = await signGate(SECRET, now);
    assert.equal(await gateValid(`${GATE_COOKIE}=${good}`, SECRET, now), true);
    assert.equal(await gateValid(`${GATE_COOKIE}=${good}`, SECRET, now + 13 * 3600_000), false);
    assert.equal(await gateValid(`${GATE_COOKIE}=${await signGate('baska', now)}`, SECRET, now), false);
    const [v, exp, sig] = good.split('.');
    assert.equal(await gateValid(`${GATE_COOKIE}=${v}.${Number(exp) + 99999}.${sig}`, SECRET, now), false);
    assert.equal(await gateValid(`${GATE_COOKIE}=bozuk`, SECRET, now), false);
    assert.equal(await gateValid(null, SECRET, now), false);
  });

  test('ödeme bildirimleri ve zamanlanmış görevler kapıdan muaftır', async () => {
    const env = openEnv({ TURNSTILE_SECRET_KEY: SECRET });
    for (const p of ['/api/v1/billing/webhooks/dodo', '/api/v1/internal/notify-unlock']) {
      const res = await onRequest({ request: req(p, { method: 'POST', body: '{}' }), env });
      assert.equal(res.status, 200, p);
    }
  });

  test('Google ile giriş sayfa geçişleri kapıdan muaftır; Render uyuyorsa giriş sayfasına dostça döner', async () => {
    const env = openEnv({ TURNSTILE_SECRET_KEY: SECRET });
    for (const p of ['/api/v1/auth/google/start', '/api/v1/auth/google/callback?state=a&code=b']) {
      const res = await onRequest({ request: req(p), env });
      assert.equal(res.status, 200, p);
    }
    globalThis.fetch = (async () => { throw new Error('bağlantı yok'); }) as typeof fetch;
    const down = await onRequest({ request: req('/api/v1/auth/google/start'), env });
    assert.equal(down.status, 302);
    assert.equal(down.headers.get('Location'), '/login?google=gecici');
  });

  test('sezon kapalıyken sunucu hiç uyandırılmaz', async () => {
    // Gelecekte açılacak tek seferlik pencere: şu an sezon öncesi (kapalı)
    const closed = openEnv({
      TURNSTILE_SECRET_KEY: SECRET,
      SEASON_OVERRIDE_OPENS_AT: new Date(Date.now() + 10 * 86_400_000).toISOString(),
      SEASON_OVERRIDE_UNLOCK_AT: new Date(Date.now() + 20 * 86_400_000).toISOString(),
      SEASON_OVERRIDE_CLOSES_AT: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    });
    const res = await onRequest({ request: req('/api/v1/trees/mine'), env: closed });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.equal(body.error.code, 'SEASON_CLOSED');
    assert.doesNotMatch(body.error.message, /sunucu|server|api/i);
    assert.equal(calls.length, 0);
    // Kapalı sezonda da hesaba girilebilsin diye kapı çalışır
    const gate = await onRequest({ request: req('/api/v1/gate', { method: 'POST', body: JSON.stringify({ token: 'tok' }) }), env: closed });
    assert.equal(gate.status, 204);
  });

  test('Render adresi yoksa ziyaretçiye teknik olmayan bir bakım mesajı gösterilir', async () => {
    const res = await onRequest({ request: req('/api/v1/session'), env: { ...openEnv(), RENDER_API_ORIGIN: '' } });
    assert.equal(res.status, 503);
    assert.doesNotMatch((await res.json()).error.message, /RENDER|ORIGIN|tanımlı/);
  });
});

describe('Site Worker', () => {
  test('yalnızca /api/* kenar kapısına gider; diğer her şey statik dosyalardan gelir', async () => {
    const served: string[] = [];
    const env = { ...openEnv(), ASSETS: { fetch: async (r: Request) => { served.push(new URL(r.url).pathname); return new Response('<html>'); } } };
    const page = await worker.fetch(req('/u/elif.6423'), env);
    assert.equal(await page.text(), '<html>');
    assert.deepEqual(served, ['/u/elif.6423']);
    const api = await worker.fetch(req('/api/v1/season'), env);
    assert.equal((await api.json()).edge, true);
    assert.deepEqual(served, ['/u/elif.6423']);
  });
});
