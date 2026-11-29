import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { seasonState, seasonForYear } from '../../shared/season.ts';
import { BASE_TREE, PASSWORD, registerVerified, startTestApp, type TestApp } from './helpers.ts';
import { MailSendError } from '../../server/src/mail/mailer.ts';

const at = (iso: string) => Date.parse(iso);

describe('Sezon takvimi (her yıl otomatik)', () => {
  test('açılış 24 Kasım 00:00, kilit 1 Ocak 00:00, kapanış 31 Ocak 23:59:59 (İstanbul)', () => {
    const s = seasonForYear(2026);
    assert.equal(new Date(s.opensAt).toISOString(), '2026-11-23T21:00:00.000Z');
    assert.equal(new Date(s.unlockAt).toISOString(), '2026-12-31T21:00:00.000Z');
    assert.equal(new Date(s.closesAt).toISOString(), '2027-01-31T20:59:59.999Z');
  });

  test('evreler doğru hesaplanır ve yıl sınırlarını aşar', () => {
    assert.equal(seasonState(at('2026-11-23T23:59:59+03:00')).phase, 'closed');
    assert.equal(seasonState(at('2026-11-24T00:00:00+03:00')).phase, 'open');
    assert.equal(seasonState(at('2026-12-31T23:59:59+03:00')).phase, 'open');
    const reveal = seasonState(at('2027-01-01T00:00:00+03:00'));
    assert.equal(reveal.phase, 'reveal');
    assert.equal(reveal.id, '2026');
    assert.equal(seasonState(at('2027-01-31T23:59:00+03:00')).phase, 'reveal');
    const closed = seasonState(at('2027-02-01T00:00:00+03:00'));
    assert.equal(closed.phase, 'closed');
    assert.equal(new Date(closed.nextOpensAt).toISOString(), '2027-11-23T21:00:00.000Z');
    assert.equal(seasonState(at('2027-07-15T12:00:00+03:00')).id, '2027');
    assert.equal(seasonState(at('2028-12-20T12:00:00+03:00')).phase, 'open');
    assert.equal(seasonState(at('2028-12-20T12:00:00+03:00')).id, '2028');
  });
});

describe('Sezon kapısı API’de', () => {
  let app: TestApp;
  after(async () => app?.close());

  test('kapalı dönemde ağaç, mesaj ve kayıt kapalı; hesap yönetimi açık', async () => {
    app = await startTestApp();
    const owner = await registerVerified(app, 'sezon@ornek.com', 'Sezon');
    const tree = await owner.post('/api/v1/trees', { ...BASE_TREE, title: 'Takvim' });
    assert.equal(tree.status, 201);

    app.clock.set(at('2027-03-10T12:00:00+03:00'));
    const season = await app.client().get('/api/v1/season');
    assert.equal(season.json.phase, 'closed');
    assert.equal(season.json.nextOpensAt, '2027-11-23T21:00:00.000Z');

    const reg = await app.client().post('/api/v1/auth/register', { email: 'yeni@ornek.com', password: PASSWORD, displayName: 'Yeni', acceptTerms: true, ageConfirmed: true });
    assert.equal(reg.status, 503);
    assert.equal(reg.json.error.code, 'SEASON_CLOSED');
    assert.equal((await app.client().get(`/api/v1/trees/${tree.json.tree.slug}`)).status, 503);
    assert.equal((await app.client().get('/api/v1/trees/discover')).status, 503);

    const c = app.client();
    assert.equal((await c.post('/api/v1/auth/login', { email: 'sezon@ornek.com', password: PASSWORD })).status, 200);
    assert.equal((await c.get('/api/v1/users/me/export')).status, 200, 'KVKK: veri indirme kapalı dönemde de çalışır');
    assert.equal((await c.post('/api/v1/trees', { ...BASE_TREE, title: 'Kapalı' })).status, 503);
  });

  test('okuma döneminde (1–31 Ocak) yeni ağaç ve mesaj yok, mektuplar açık', async () => {
    app.clock.set(at('2026-12-20T12:00:00+03:00'));
    const owner = app.client();
    await owner.post('/api/v1/auth/login', { email: 'sezon@ornek.com', password: PASSWORD });
    const t = await owner.post('/api/v1/trees', { ...BASE_TREE, title: 'Aralık' });
    assert.equal(t.status, 201);
    const slug = t.json.tree.slug;
    const friend = await registerVerified(app, 'dost@ornek.com', 'Dost');
    const sent = await friend.post(`/api/v1/trees/${slug}/messages`, { kind: 'note', content: 'Mutlu yıllar!', ornament: { catalogId: 'orn_star_mini' } });
    assert.equal(sent.status, 201);

    app.clock.set(at('2027-01-02T10:00:00+03:00'));
    await owner.post('/api/v1/auth/login', { email: 'sezon@ornek.com', password: PASSWORD });
    const late = await friend.post(`/api/v1/trees/${slug}/messages`, { kind: 'note', content: 'Geç kaldım', ornament: { catalogId: 'orn_star_mini' } });
    assert.equal(late.status, 403);
    assert.equal(late.json.error.code, 'SEASON_REVEAL');
    assert.equal((await owner.post('/api/v1/trees', { ...BASE_TREE, title: 'Ocak' })).json.error.code, 'SEASON_REVEAL');
    const open = await owner.get(`/api/v1/messages/${sent.json.id}`);
    assert.equal(open.status, 200);
    assert.equal(open.json.content, 'Mutlu yıllar!');
  });

  test('1 Ocak bildirimi: yalnızca okuma döneminde, gizli anahtarla ve bir kez gönderilir', async () => {
    const hit = (auth?: string) => app.client().req('POST', '/api/v1/internal/notify-unlock', undefined, auth ? { Authorization: `Bearer ${auth}` } : {});
    assert.equal((await hit()).status, 404);
    assert.equal((await hit('yanlis-anahtar')).status, 404);
    // Kota dolarsa (ücretsiz e-posta planı) kimse "gönderildi" sayılmaz; sonraki çalıştırma yeniden dener.
    const realSend = app.deps.mailer.send;
    app.deps.mailer.send = async () => { throw new MailSendError('E-posta kotası doldu', 429, true); };
    const blocked = await hit('cron-test-secret-123456');
    app.deps.mailer.send = realSend;
    assert.equal(blocked.status, 200);
    assert.equal(blocked.json.processed, 0);
    assert.ok(blocked.json.pending >= 1);
    const first = await hit('cron-test-secret-123456');
    assert.equal(first.status, 200);
    assert.ok(first.json.processed >= 1);
    assert.equal(first.json.pending, undefined);
    assert.ok((app.deps.mailer.outbox ?? []).some((m) => m.tag === 'unlock'));
    const again = await hit('cron-test-secret-123456');
    assert.equal(again.json.already, true);
  });
});
