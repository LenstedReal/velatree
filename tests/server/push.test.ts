// Tarayıcı bildirimleri: RFC 8291 şifreleme (resmî test vektörü), VAPID imzası, abonelik uçları ve tetikleyiciler.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createHmac, createPublicKey, randomBytes, verify } from 'node:crypto';
import { encryptPayload, isPushEndpoint, vapidAuthorization, vapidKeys } from '../../server/src/push/webpush.ts';
import { BASE_TREE, registerVerified, startTestApp, type TestApp } from './helpers.ts';
import { MailSendError } from '../../server/src/mail/mailer.ts';

const hmac = (k: Buffer, d: Buffer) => createHmac('sha256', k).update(d).digest();

/** Tarayıcı tarafı: RFC 8291'e göre şifreyi çözer. */
function decrypt(body: Buffer, uaPrivate: Buffer, authSecret: Buffer): string {
  const salt = body.subarray(0, 16);
  const idlen = body[20];
  const asPublic = body.subarray(21, 21 + idlen);
  const ct = body.subarray(21 + idlen);
  const ua = createECDH('prime256v1');
  ua.setPrivateKey(uaPrivate);
  const uaPublic = ua.getPublicKey();
  const shared = ua.computeSecret(asPublic);
  const ikm = hmac(hmac(authSecret, shared), Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const d = createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  assert.equal(plain[plain.length - 1], 2, 'son kayıt ayıracı');
  return plain.subarray(0, plain.length - 1).toString('utf8');
}

function browserKeys() {
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const auth = randomBytes(16);
  return { priv: ua.getPrivateKey(), auth, json: { p256dh: ua.getPublicKey().toString('base64url'), auth: auth.toString('base64url') } };
}

describe('Web Push şifreleme ve imza', () => {
  test('RFC 8291 Ek A test vektörü birebir üretilir', () => {
    const b = (s: string) => Buffer.from(s, 'base64url');
    const out = encryptPayload(
      { p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4', auth: 'BTBZMqHH6r4Tts7J_aSIgg' },
      Buffer.from('When I grow up, I want to be a watermelon'),
      b('DGv6ra1nlYgDCS1FRnbzlw'),
      b('yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw'),
    );
    assert.equal(out.toString('base64url'), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
  });

  test('tarayıcı kendi anahtarıyla yükü çözebilir', () => {
    const k = browserKeys();
    const body = encryptPayload(k.json, Buffer.from('{"title":"Merhaba ✦"}'));
    assert.equal(decrypt(body, k.priv, k.auth), '{"title":"Merhaba ✦"}');
  });

  test('VAPID imzası açık anahtarla doğrulanır; anahtar kararlı türetilir', () => {
    const keys = vapidKeys('oturum-sirri', 'mailto:velaglowtree@gmail.com');
    assert.equal(vapidKeys('oturum-sirri', 'mailto:velaglowtree@gmail.com').publicKey, keys.publicKey);
    assert.notEqual(vapidKeys('baska-sir', 'mailto:x@y.z').publicKey, keys.publicKey);
    const header = vapidAuthorization(keys, 'https://fcm.googleapis.com/fcm/send/abc', Date.parse('2026-12-10T12:00:00Z'));
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    assert.ok(m);
    const claims = JSON.parse(Buffer.from(m[2], 'base64url').toString());
    assert.equal(claims.aud, 'https://fcm.googleapis.com');
    assert.equal(claims.sub, 'mailto:velaglowtree@gmail.com');
    assert.equal(claims.exp, Date.parse('2026-12-10T12:00:00Z') / 1000 + 12 * 3600);
    const pub = Buffer.from(m[4], 'base64url');
    const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: pub.subarray(1, 33).toString('base64url'), y: pub.subarray(33).toString('base64url') }, format: 'jwk' });
    assert.ok(verify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(m[3], 'base64url')));
  });

  test('yalnızca bilinen bildirim servislerine istek atılır', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-par02p.notify.windows.com/w/?token=x']) assert.ok(isPushEndpoint(ok), ok);
    for (const bad of ['http://fcm.googleapis.com/x', 'https://fcm.googleapis.com.evil.example/x', 'https://127.0.0.1/x', 'https://169.254.169.254/latest', 'https://user:pw@fcm.googleapis.com/x', 'https://fcm.googleapis.com:8443/x', 'nope']) assert.ok(!isPushEndpoint(bad), bad);
  });
});

describe('Bildirim abonelikleri ve tetikleyiciler', () => {
  let app: TestApp;
  const pushes: Array<{ url: string; headers: Record<string, string>; body: Buffer }> = [];
  let status = 201;
  const fakeFetch = (async (url: string | URL, init?: RequestInit) => {
    pushes.push({ url: String(url), headers: init?.headers as Record<string, string>, body: Buffer.from(init?.body as Uint8Array) });
    return new Response(null, { status });
  }) as unknown as typeof fetch;
  const waitPush = async (n: number) => { for (let i = 0; i < 100 && pushes.length < n; i++) await new Promise((r) => setTimeout(r, 10)); };

  before(async () => { app = await startTestApp({}, { fetch: fakeFetch }); });
  after(async () => app.close());

  test('abone olur, deneme bildirimi şifreli ve imzalı gider; girişsiz abonelik yok', async () => {
    const owner = await registerVerified(app, 'bildirim@ornek.com', 'Bildirim');
    const k = browserKeys();
    const endpoint = 'https://fcm.googleapis.com/fcm/send/cihaz-1';
    assert.equal((await app.client().post('/api/v1/push/subscribe', { endpoint, keys: k.json })).status, 401);
    assert.equal((await owner.post('/api/v1/push/subscribe', { endpoint: 'https://127.0.0.1/x', keys: k.json })).json.error.code, 'PUSH_UNSUPPORTED');
    assert.equal((await owner.post('/api/v1/push/subscribe', { endpoint, keys: k.json, expirationTime: null })).status, 200);
    assert.equal((await owner.get('/api/v1/session')).json.features.push, true);
    assert.match((await owner.get('/api/v1/push/key')).json.publicKey, /^B[A-Za-z0-9_-]{86}$/);

    const r = await owner.post('/api/v1/push/test');
    assert.equal(r.status, 200);
    assert.equal(r.json.sent, 1);
    const p = pushes.at(-1)!;
    assert.equal(p.url, endpoint);
    assert.equal(p.headers['Content-Encoding'], 'aes128gcm');
    assert.match(p.headers.Authorization, /^vapid t=.+, k=B/);
    assert.ok(Number(p.headers.TTL) > 0);
    assert.equal(JSON.parse(decrypt(p.body, k.priv, k.auth)).title, 'Bildirimler açık ✦');

    // Ağaca mektup bırakılınca sahibine bildirim; 10 dakika içinde ikincisi gönderilmez
    const t = await owner.post('/api/v1/trees', { ...BASE_TREE, title: 'Bildirim Ağacı', privacy: 'unlisted' });
    const friend = await registerVerified(app, 'dost2@ornek.com', 'Deniz');
    const before = pushes.length;
    await friend.post(`/api/v1/trees/${t.json.tree.slug}/messages`, { kind: 'letter', content: 'Gizli mektup', ornament: { catalogId: 'orn_star_mini' } });
    await waitPush(before + 1);
    const msg = JSON.parse(decrypt(pushes.at(-1)!.body, k.priv, k.auth));
    assert.equal(msg.title, 'Bildirim Ağacı ✦');
    assert.match(msg.body, /Deniz ağacına bir mektup bıraktı/);
    assert.ok(!JSON.stringify(msg).includes('Gizli mektup'), 'mühürlü içerik bildirimde yok');
    await friend.post(`/api/v1/trees/${t.json.tree.slug}/messages`, { kind: 'note', content: 'ikinci', ornament: { catalogId: 'orn_star_mini' } });
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(pushes.length, before + 1);

    // 1 Ocak: mektupların açıldı bildirimi
    app.clock.set(Date.parse('2027-01-01T00:00:05+03:00'));
    const n = pushes.length;
    const job = await app.client().req('POST', '/api/v1/internal/notify-unlock', undefined, { Authorization: 'Bearer cron-test-secret-123456' });
    assert.equal(job.status, 200);
    await waitPush(n + 1);
    assert.equal(JSON.parse(decrypt(pushes.at(-1)!.body, k.priv, k.auth)).title, 'Mektupların açıldı! ✦');
  });

  test('geçersizleşen abonelik (410) silinir; abonelikten çıkılabilir', async () => {
    app.clock.set(Date.parse('2026-12-11T12:00:00+03:00'));
    const c = await registerVerified(app, 'cikis@ornek.com', 'Çıkış');
    const k = browserKeys();
    await c.post('/api/v1/push/subscribe', { endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/eski', keys: k.json });
    status = 410;
    const r = await c.post('/api/v1/push/test');
    status = 201;
    assert.equal(r.json.error.code, 'PUSH_NOT_DELIVERED');
    assert.equal(await app.deps.db.pushSubscriptions.count({ endpoint: 'https://updates.push.services.mozilla.com/wpush/v2/eski' }), 0);
    await c.post('/api/v1/push/subscribe', { endpoint: 'https://web.push.apple.com/yeni', keys: k.json });
    assert.equal((await c.post('/api/v1/push/unsubscribe', { endpoint: 'https://web.push.apple.com/yeni' })).status, 200);
    assert.equal(await app.deps.db.pushSubscriptions.count({ endpoint: 'https://web.push.apple.com/yeni' }), 0);
  });
});

describe('1 Ocak: e-posta kotası dolsa da bildirim bir kez gider', () => {
  test('kota dolunca bildirim yine gider; e-posta sonraki çalıştırmada gider, bildirim tekrarlanmaz', async () => {
    const sent: string[] = [];
    const f = (async (url: string | URL) => { sent.push(String(url)); return new Response(null, { status: 201 }); }) as unknown as typeof fetch;
    const app = await startTestApp({}, { fetch: f });
    try {
      app.clock.set(Date.parse('2026-12-11T12:00:00+03:00'));
      const owner = await registerVerified(app, 'kota@ornek.com', 'Kota');
      const k = browserKeys();
      assert.equal((await owner.post('/api/v1/push/subscribe', { endpoint: 'https://fcm.googleapis.com/fcm/send/kota', keys: k.json })).status, 200);
      const t = await owner.post('/api/v1/trees', { ...BASE_TREE, title: 'Kota Ağacı', privacy: 'unlisted' });
      const friend = await registerVerified(app, 'kota-dost@ornek.com', 'Dost');
      assert.equal((await friend.post(`/api/v1/trees/${t.json.tree.slug}/messages`, { kind: 'letter', content: 'Merhaba', ornament: { catalogId: 'orn_star_mini' } })).status, 201);
      await new Promise((r) => setTimeout(r, 60)); // "ağacına mektup geldi" bildirimi
      app.clock.set(Date.parse('2027-01-01T00:00:05+03:00'));
      const hit = () => app.client().req('POST', '/api/v1/internal/notify-unlock', undefined, { Authorization: 'Bearer cron-test-secret-123456' });
      const before = sent.length;
      const realSend = app.deps.mailer.send;
      app.deps.mailer.send = async () => { throw new MailSendError('E-posta kotası doldu', 429, true); };
      const first = await hit();
      app.deps.mailer.send = realSend;
      assert.equal(first.status, 200);
      assert.equal(first.json.pending, 1, 'e-posta sonraya kaldı');
      for (let i = 0; i < 100 && sent.length < before + 1; i++) await new Promise((r) => setTimeout(r, 10));
      assert.equal(sent.length, before + 1, 'kota dolu olsa da "mektupların açıldı" bildirimi gitti');
      const second = await hit();
      assert.equal(second.json.processed, 1, 'e-posta ikinci çalıştırmada gitti');
      assert.equal(second.json.pending, undefined);
      await new Promise((r) => setTimeout(r, 60));
      assert.equal(sent.length, before + 1, 'bildirim ikinci kez gönderilmedi');
      assert.equal((await hit()).json.already, true);
    } finally {
      await app.close();
    }
  });
});
