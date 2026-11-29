import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { latestLink, startTestApp } from './helpers.ts';

describe('Hesap ve oturum', () => {
  let app: Awaited<ReturnType<typeof startTestApp>>;
  before(async () => { app = await startTestApp(); });
  after(async () => { await app.close(); });

  const reg = { email: 'Deniz@Ornek.com', password: 'kuzey-isigi-2026', displayName: 'Deniz', acceptTerms: true, ageConfirmed: true };

  test('kayıt olur, oturum açılır ve doğrulama e-postası gider', async () => {
    const c = app.client();
    const r = await c.post('/api/v1/auth/register', reg);
    assert.equal(r.status, 201);
    assert.equal(r.json.user.email, 'Deniz@Ornek.com');
    assert.equal(r.json.user.emailVerified, false);
    assert.ok(r.json.csrfToken);
    assert.ok([...c.cookies.keys()].includes('vgt_sid'));
    assert.equal(r.text.includes('passwordHash'), false, 'parola özeti yanıtta olmamalı');
    const s = await c.get('/api/v1/session');
    assert.equal(s.json.user.displayName, 'Deniz');
  });

  test('aynı e-posta (büyük/küçük harf farkıyla) tekrar kayıt olamaz', async () => {
    const r = await app.client().post('/api/v1/auth/register', { ...reg, email: 'deniz@ornek.com' });
    assert.equal(r.status, 409);
    assert.equal(r.json.error.code, 'EMAIL_UNAVAILABLE');
  });

  test('zayıf ve yaygın şifreler reddedilir', async () => {
    const r = await app.client().post('/api/v1/auth/register', { ...reg, email: 'zayif@ornek.com', password: 'password123' });
    assert.equal(r.status, 400);
    assert.equal(r.json.error.code, 'VALIDATION_ERROR');
  });

  test('hatalı şifre ile var olmayan hesap aynı yanıtı alır', async () => {
    const a = await app.client().post('/api/v1/auth/login', { email: reg.email, password: 'yanlis-sifre-1' });
    const b = await app.client().post('/api/v1/auth/login', { email: 'yok@ornek.com', password: 'yanlis-sifre-1' });
    assert.equal(a.status, 401);
    assert.equal(b.status, 401);
    assert.deepEqual(a.json.error.message, b.json.error.message);
  });

  test('e-posta doğrulama bağlantısı tek kullanımlıktır', async () => {
    const c = app.client();
    await c.post('/api/v1/auth/login', { email: reg.email, password: reg.password });
    const token = await latestLink(app, 'verify_email');
    const ok = await c.post('/api/v1/auth/verify-email', { token });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.session.user.emailVerified, true);
    const again = await c.post('/api/v1/auth/verify-email', { token });
    assert.equal(again.status, 400);
    assert.equal(again.json.error.code, 'TOKEN_INVALID');
  });

  test('CSRF belirteci olmadan değiştirici istek reddedilir', async () => {
    const c = app.client();
    await c.post('/api/v1/auth/login', { email: reg.email, password: reg.password });
    c.csrf = null;
    const r = await c.post('/api/v1/auth/logout-all', {});
    assert.equal(r.status, 403);
    assert.equal(r.json.error.code, 'CSRF_INVALID');
  });

  test('yabancı kaynaktan (Origin) gelen istek reddedilir', async () => {
    const r = await app.client().post('/api/v1/auth/login', { email: reg.email, password: reg.password }, { Origin: 'https://kotu-site.example' });
    assert.equal(r.status, 403);
    assert.equal(r.json.error.code, 'ORIGIN_NOT_ALLOWED');
  });

  test('çıkış yapınca oturum sunucuda iptal edilir', async () => {
    const c = app.client();
    await c.post('/api/v1/auth/login', { email: reg.email, password: reg.password });
    const cookie = c.cookies.get('vgt_sid') as string;
    await c.post('/api/v1/auth/logout', {});
    c.cookies.set('vgt_sid', cookie); // eski çerezi zorla geri gönder
    const s = await c.get('/api/v1/session');
    assert.equal(s.json.user, null);
  });

  test('oturum hareketsizlik süresi dolunca geçersiz olur', async () => {
    const c = app.client();
    await c.post('/api/v1/auth/login', { email: reg.email, password: reg.password });
    app.clock.advance(8 * 24 * 3600 * 1000);
    const s = await c.get('/api/v1/session');
    assert.equal(s.json.user, null);
    app.clock.set(Date.parse('2026-12-10T12:00:00+03:00'));
  });

  test('şifre sıfırlama: tüm oturumlar kapanır, yeni şifre çalışır, bağlantı tekrar kullanılamaz', async () => {
    const other = app.client();
    await other.post('/api/v1/auth/login', { email: reg.email, password: reg.password });
    const f = await app.client().post('/api/v1/auth/forgot-password', { email: reg.email });
    assert.equal(f.status, 202);
    await new Promise((r) => setTimeout(r, 120));
    const token = await latestLink(app, 'reset_password');
    const r = await app.client().post('/api/v1/auth/reset-password', { token, password: 'yeni-kar-tanesi-9' });
    assert.equal(r.status, 200);
    assert.equal((await other.get('/api/v1/session')).json.user, null, 'eski oturum kapanmalı');
    assert.equal((await app.client().post('/api/v1/auth/login', { email: reg.email, password: 'yeni-kar-tanesi-9' })).status, 200);
    assert.equal((await app.client().post('/api/v1/auth/reset-password', { token, password: 'baska-sifre-77' })).status, 400);
  });

  test('var olmayan e-posta için sıfırlama isteği de 202 döner (hesap ifşa edilmez)', async () => {
    const r = await app.client().post('/api/v1/auth/forgot-password', { email: 'hic-yok@ornek.com' });
    assert.equal(r.status, 202);
  });

  test('art arda hatalı girişlerde hesap geçici kilitlenir', async () => {
    for (let i = 0; i < 5; i++) await app.client().post('/api/v1/auth/login', { email: 'kilit@ornek.com', password: `yanlis-${i}-sifre` });
    const r = await app.client().post('/api/v1/auth/login', { email: 'kilit@ornek.com', password: 'yanlis-son-sifre' });
    assert.equal(r.status, 429);
    assert.ok(r.headers.get('retry-after'));
  });

  test('API yanıtları güvenlik başlıkları taşır; JSON dışı gövde 415 alır', async () => {
    const r = await app.client().get('/api/v1/session');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('cache-control'), 'no-store');
    const bad = await app.client().req('POST', '/api/v1/auth/login', 'email=a', { 'Content-Type': 'application/x-www-form-urlencoded' });
    assert.equal(bad.status, 415);
    const notFound = await app.client().get('/api/v1/yok');
    assert.equal(notFound.status, 404);
    assert.ok(notFound.json.error.requestId);
  });
});
