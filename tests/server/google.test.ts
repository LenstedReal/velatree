// Google ile giriş: yetkilendirme kodu + PKCE, hesap açma, mevcut hesaba bağlama, şifresiz hesap silme.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PASSWORD, startTestApp, type TestApp, type TestClient } from './helpers.ts';
import { displayNameFrom, safeNext } from '../../server/src/modules/auth/google.ts';

const CLIENT_ID = 'test-client.apps.googleusercontent.com';
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jwt = (claims: Record<string, unknown>) => `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64(claims)}.imza`;

describe('Google ile giriş', () => {
  let app: TestApp;
  // Sahte Google belirteç ucu: test, dönecek kimlik bilgilerini her girişten önce ayarlar.
  let identity: Record<string, unknown> = {};
  const tokenCalls: URLSearchParams[] = [];
  const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
    if (String(url) !== 'https://oauth2.googleapis.com/token') throw new Error(`beklenmeyen istek: ${url}`);
    const form = new URLSearchParams(String(init?.body ?? ''));
    tokenCalls.push(form);
    const now = Math.floor(app.clock.now() / 1000);
    const claims = { iss: 'https://accounts.google.com', aud: CLIENT_ID, iat: now, exp: now + 3600, ...identity };
    return new Response(JSON.stringify({ access_token: 'x', id_token: jwt(claims), token_type: 'Bearer' }), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as unknown as typeof fetch;

  before(async () => {
    app = await startTestApp({ GOOGLE_CLIENT_ID: CLIENT_ID, GOOGLE_CLIENT_SECRET: 'gizli' }, { fetch: fakeFetch });
  });
  after(async () => app.close());

  /** Tarayıcının yaptığını taklit eder: başlat → Google'dan kodla dön. */
  async function signIn(c: TestClient, who: Record<string, unknown>, opts: { next?: string; state?: string; nonce?: string } = {}) {
    app.deps.limiter.reset('google:127.0.0.1');
    const start = await c.get(`/api/v1/auth/google/start${opts.next ? `?next=${encodeURIComponent(opts.next)}` : ''}`);
    assert.equal(start.status, 302);
    const google = new URL(start.headers.get('location') ?? '');
    identity = { nonce: opts.nonce ?? google.searchParams.get('nonce'), ...who };
    const state = opts.state ?? google.searchParams.get('state');
    const back = await c.get(`/api/v1/auth/google/callback?state=${encodeURIComponent(String(state))}&code=kod-123`);
    return { start, google, back, location: back.headers.get('location') ?? '' };
  }

  test('başlatma: Google’a PKCE, state ve nonce ile yönlendirir', async () => {
    const c = app.client();
    const r = await c.get('/api/v1/auth/google/start');
    assert.equal(r.status, 302);
    const u = new URL(r.headers.get('location') ?? '');
    assert.equal(u.origin + u.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(u.searchParams.get('client_id'), CLIENT_ID);
    assert.equal(u.searchParams.get('redirect_uri'), `${app.origin}/api/v1/auth/google/callback`);
    assert.equal(u.searchParams.get('scope'), 'openid email profile');
    assert.equal(u.searchParams.get('code_challenge_method'), 'S256');
    assert.ok((u.searchParams.get('state') ?? '').length >= 20);
    assert.ok((u.searchParams.get('nonce') ?? '').length >= 20);
    assert.match(r.headers.getSetCookie().join(';'), /vgt_g=.*Path=\/api\/v1\/auth\/google.*HttpOnly/i);
  });

  test('ilk giriş hesap açar: doğrulanmış, şifresiz, ilk ad görünen ad olur', async () => {
    const c = app.client();
    const { location } = await signIn(c, { sub: 'g-1001', email: 'Deniz.Kaya@gmail.com', email_verified: true, name: 'Deniz Kaya', given_name: 'Deniz' });
    assert.equal(location, '/trees/new?welcome=1');
    assert.equal(tokenCalls.at(-1)?.get('code_verifier')?.length ? true : false, true);
    const s = await c.get('/api/v1/session');
    assert.equal(s.json.user.displayName, 'Deniz');
    assert.equal(s.json.user.email, 'Deniz.Kaya@gmail.com');
    assert.equal(s.json.user.emailVerified, true);
    assert.equal(s.json.user.hasPassword, false);
    assert.equal(s.json.user.google, true);
    assert.equal(s.json.features.google, true);
    // Şifreyle giriş yapılamaz (şifre yok) ama genel hata mesajı verilir.
    const pw = await app.client().post('/api/v1/auth/login', { email: 'deniz.kaya@gmail.com', password: PASSWORD });
    assert.equal(pw.status, 401);
  });

  test('tekrar girişte aynı hesap açılır ve güvenli "next" yoluna döner', async () => {
    const c = app.client();
    const { location } = await signIn(c, { sub: 'g-1001', email: 'deniz.kaya@gmail.com', email_verified: true, given_name: 'Deniz' }, { next: '/t/AbCdEfGhIj' });
    assert.equal(location, '/t/AbCdEfGhIj');
    assert.equal((await c.get('/api/v1/session')).json.user.displayName, 'Deniz');
    assert.equal(await app.deps.db.users.count({ normalizedEmail: 'deniz.kaya@gmail.com' }), 1);
  });

  test('state uyuşmazsa ya da çerez yoksa giriş yapılmaz', async () => {
    const c = app.client();
    const bad = await signIn(c, { sub: 'g-2', email: 'x@gmail.com', email_verified: true }, { state: 'baska-state' });
    assert.equal(bad.location, '/login?google=sure');
    const bare = await app.client().get('/api/v1/auth/google/callback?state=a&code=b');
    assert.equal(bare.headers.get('location'), '/login?google=sure');
    assert.equal((await c.get('/api/v1/session')).json.user, null);
  });

  test('nonce tutmazsa ya da e-posta doğrulanmamışsa reddedilir; iptal dostça karşılanır', async () => {
    const n = await signIn(app.client(), { sub: 'g-3', email: 'y@gmail.com', email_verified: true }, { nonce: 'sahte-nonce' });
    assert.equal(n.location, '/login?google=hata');
    const e = await signIn(app.client(), { sub: 'g-4', email: 'z@gmail.com', email_verified: false });
    assert.equal(e.location, '/login?google=eposta');
    const cancel = await app.client().get('/api/v1/auth/google/callback?error=access_denied');
    assert.equal(cancel.headers.get('location'), '/login?google=iptal');
  });

  test('doğrulanmamış şifreli hesaba bağlanınca eski şifre ve oturumlar geçersizleşir', async () => {
    app.deps.limiter.reset('register:127.0.0.1');
    const squatter = app.client();
    const reg = await squatter.post('/api/v1/auth/register', { email: 'elif@ornek.com', password: PASSWORD, displayName: 'Başkası', acceptTerms: true, ageConfirmed: true });
    assert.equal(reg.status, 201);
    const owner = app.client();
    const { location } = await signIn(owner, { sub: 'g-5', email: 'elif@ornek.com', email_verified: true, given_name: 'Elif' });
    assert.equal(location, '/dashboard');
    const me = await owner.get('/api/v1/session');
    assert.equal(me.json.user.emailVerified, true);
    assert.equal(me.json.user.hasPassword, false);
    assert.equal((await squatter.get('/api/v1/session')).json.user, null);
    assert.equal((await app.client().post('/api/v1/auth/login', { email: 'elif@ornek.com', password: PASSWORD })).status, 401);
  });

  test('şifresiz hesap: şifre değiştirme yerine yönlendirme, silme yalnızca "SİL" ile', async () => {
    const c = app.client();
    await signIn(c, { sub: 'g-6', email: 'mert@gmail.com', email_verified: true, given_name: 'Mert' });
    await c.get('/api/v1/session');
    const ch = await c.post('/api/v1/auth/change-password', { currentPassword: 'herhangi-bir-sey', newPassword: 'yeni-sifre-2026!' });
    assert.equal(ch.status, 400);
    assert.equal(ch.json.error.code, 'NO_PASSWORD');
    const wrong = await c.del('/api/v1/users/me', { confirm: 'sil değil' });
    assert.equal(wrong.status, 400);
    const ok = await c.del('/api/v1/users/me', { confirm: 'SİL' });
    assert.equal(ok.status, 200);
    assert.equal(await app.deps.db.users.count({ googleSub: 'g-6' }), 0);
  });

  test('şifreli hesap silinirken şifre yine zorunlu', async () => {
    app.deps.limiter.reset('register:127.0.0.1');
    const c = app.client();
    await c.post('/api/v1/auth/register', { email: 'sifreli@ornek.com', password: PASSWORD, displayName: 'Şifreli', acceptTerms: true, ageConfirmed: true });
    const noPw = await c.del('/api/v1/users/me', { confirm: 'SİL' });
    assert.equal(noPw.status, 400);
    assert.equal(noPw.json.error.code, 'INVALID_PASSWORD');
  });

  test('yardımcılar: açık yönlendirme yok; ad kurallara uyar', () => {
    assert.equal(safeNext('/t/abc?x=1'), '/t/abc?x=1');
    assert.equal(safeNext('//evil.example'), '');
    assert.equal(safeNext('https://evil.example'), '');
    assert.equal(safeNext('/api/v1/users/me'), '');
    assert.equal(displayNameFrom({ given_name: '🎄', name: 'Ali Veli 🎄' }, 'ali@x.com'), 'Ali Veli');
    assert.equal(displayNameFrom({}, 'k@x.com'), 'Ağaç Sever');
  });
});

describe('Google ile giriş kapalıyken', () => {
  test('anahtar yoksa düğme gizlenir, uç giriş sayfasına döner', async () => {
    const app = await startTestApp();
    try {
      const c = app.client();
      assert.equal((await c.get('/api/v1/session')).json.features.google, false);
      const r = await c.get('/api/v1/auth/google/start');
      assert.equal(r.status, 302);
      assert.equal(r.headers.get('location'), '/login?google=yok');
    } finally {
      await app.close();
    }
  });
});
