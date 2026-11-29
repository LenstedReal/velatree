import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { registerVerified, startTestApp } from './helpers.ts';

const UNLOCK = Date.parse('2027-01-01T00:00:00+03:00');

describe('Ağaçlar, gizlilik, mesaj kilidi', () => {
  let app: Awaited<ReturnType<typeof startTestApp>>;
  before(async () => { app = await startTestApp(); });
  after(async () => { await app.close(); });

  const base = { modelId: 'tree_nordic_fir', sceneId: 'aurora', topperId: 'topper_star_classic' };

  test('uçtan uca: ağaç kur → arkadaş (giriş yapmış) mektup bırakır → içerik 1 Ocak’a kadar hiçbir yanıtta yok → kilit açılır', async () => {
    const owner = await registerVerified(app, 'sahip@ornek.com', 'Sahip');
    const created = await owner.post('/api/v1/trees', { ...base, title: 'Kuzey Ağacım', privacy: 'unlisted' });
    assert.equal(created.status, 201);
    const { slug, id, revision } = created.json.tree;
    assert.match(slug, /^[0-9A-Za-z]{10}$/);

    const save = await owner.put(`/api/v1/trees/${id}/layout`, {
      expectedRevision: revision,
      items: [{ uid: 'a1', catalogId: 'orn_bauble_ruby', transform: { position: { x: 0.2, y: 1.5, z: -0.1 }, rotation: { x: 0, y: 1.2, z: 0 }, scale: 1 }, visible: true }],
    });
    assert.equal(save.status, 200);
    assert.equal(save.json.revision, revision + 1);

    const reload = await owner.get(`/api/v1/trees/${slug}`);
    assert.equal(reload.json.layout.items[0].transform.position.y, 1.5, 'sayfa yenilenince süs aynı yerde');

    const stale = await owner.put(`/api/v1/trees/${id}/layout`, { expectedRevision: revision, items: [] });
    assert.equal(stale.status, 409, 'eski revizyonla kayıt çakışma vermeli');

    const secret = 'Seni çok seviyorum, yeni yılın ışıkla dolsun!';
    // Giriş yapmayan kimse mesaj bırakamaz (misafir ya da adı gizli mesaj yok).
    const stranger = await app.client().post(`/api/v1/trees/${slug}/messages`, { kind: 'letter', content: secret, anonymous: true, guestName: 'Gizli', ornament: { catalogId: 'orn_bauble_gold' } });
    assert.equal(stranger.status, 401);
    assert.equal((await app.client().get(`/api/v1/trees/${slug}`)).json.viewer.canMessage, false);
    const guest = await registerVerified(app, 'can@ornek.com', 'Can');
    const sent = await guest.post(`/api/v1/trees/${slug}/messages`, { kind: 'letter', content: secret, anonymous: true, ornament: { catalogId: 'orn_bauble_gold' } });
    assert.equal(sent.status, 201);
    assert.equal(sent.json.ornament.senderName, 'Can', '"anonim" isteği yok sayılır: gönderenin adı görünür');
    const messageId = sent.json.id;

    const pub = await guest.get(`/api/v1/trees/${slug}/ornaments`);
    assert.equal(pub.json.items.length, 1);
    assert.equal(pub.text.includes(secret), false);

    const list = await owner.get(`/api/v1/trees/${slug}/messages?page=1`);
    assert.equal(list.status, 200);
    assert.equal(list.json.items[0].locked, true);
    assert.equal(list.text.includes(secret), false, 'kilitliyken liste içeriği taşımamalı');
    assert.equal(list.json.pageSize, 7);

    const locked = await owner.get(`/api/v1/messages/${messageId}`);
    assert.equal(locked.status, 423);
    assert.equal(locked.text.includes(secret), false);

    const intruder = await registerVerified(app, 'merakli@ornek.com', 'Meraklı');
    assert.equal((await intruder.get(`/api/v1/trees/${slug}/messages`)).status, 404, 'başkası gelen kutusunu göremez');

    app.clock.set(UNLOCK + 1000);
    // 3 hafta sonra eski oturumlar hareketsizlikten düşmüş olur: yılbaşı gecesi yeniden giriş.
    assert.equal((await owner.get('/api/v1/session')).json.user, null);
    await owner.post('/api/v1/auth/login', { email: 'sahip@ornek.com', password: 'kuzey-isigi-2026' });
    await intruder.post('/api/v1/auth/login', { email: 'merakli@ornek.com', password: 'kuzey-isigi-2026' });
    const open = await owner.get(`/api/v1/messages/${messageId}`);
    assert.equal(open.status, 200);
    assert.equal(open.json.content, secret);
    assert.equal(open.json.senderName, 'Can');
    assert.equal((await intruder.get(`/api/v1/messages/${messageId}`)).status, 404, 'kilit açılınca bile yalnızca sahip okur');
    app.clock.set(Date.parse('2026-12-10T12:00:00+03:00'));

    const stored = await app.deps.db.messages.findOne({ _id: messageId });
    assert.ok(stored && !stored.sealedContent.includes('seviyorum'), 'içerik veritabanında şifreli');
  });

  test('özel ağaç sahibi dışında 404; herkese açık olmayanlar keşfette görünmez', async () => {
    const owner = await registerVerified(app, 'gizli@ornek.com', 'Gizli');
    const priv = await owner.post('/api/v1/trees', { ...base, title: 'Özel', privacy: 'private' });
    const pub = await owner.post('/api/v1/trees', { ...base, title: 'Açık', privacy: 'public' });
    assert.equal((await app.client().get(`/api/v1/trees/${priv.json.tree.slug}`)).status, 404);
    assert.equal((await owner.get(`/api/v1/trees/${priv.json.tree.slug}`)).status, 200);
    const d = await app.client().get('/api/v1/trees/discover?sort=new');
    const slugs = d.json.items.map((t: { slug: string }) => t.slug);
    assert.ok(slugs.includes(pub.json.tree.slug));
    assert.ok(!slugs.includes(priv.json.tree.slug));
  });

  test('başkasının ağacı değiştirilemez ve silinemez', async () => {
    const owner = await registerVerified(app, 'asil@ornek.com', 'Asıl');
    const t = await owner.post('/api/v1/trees', { ...base, title: 'Benim', privacy: 'public' });
    const other = await registerVerified(app, 'diger@ornek.com', 'Diğer');
    assert.equal((await other.patch(`/api/v1/trees/${t.json.tree.id}`, { expectedRevision: 1, title: 'Ele geçirildi' })).status, 404);
    assert.equal((await other.del(`/api/v1/trees/${t.json.tree.id}`)).status, 404);
    assert.equal((await other.put(`/api/v1/trees/${t.json.tree.id}/layout`, { expectedRevision: 1, items: [] })).status, 404);
  });

  test('geçersiz katalog kimliği ve premium öğe reddedilir', async () => {
    const owner = await registerVerified(app, 'katalog@ornek.com', 'Katalog');
    const bad = await owner.post('/api/v1/trees', { ...base, modelId: 'tree_yok', title: 'X' });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error.code, 'INVALID_CATALOG_ID');
    const premium = await owner.post('/api/v1/trees', { ...base, sceneId: 'golden_sunset', title: 'Y' });
    assert.equal(premium.status, 403);
    assert.equal(premium.json.error.code, 'PREMIUM_REQUIRED');
  });

  test('ücretsiz planda ağaç sınırı uygulanır', async () => {
    const owner = await registerVerified(app, 'sinir@ornek.com', 'Sınır');
    for (let i = 0; i < 3; i++) assert.equal((await owner.post('/api/v1/trees', { ...base, title: `Ağaç ${i}` })).status, 201);
    const fourth = await owner.post('/api/v1/trees', { ...base, title: 'Dördüncü' });
    assert.equal(fourth.status, 403);
    assert.equal(fourth.json.error.code, 'TREE_LIMIT');
  });

  test('engellenen gönderen yeniden mesaj bırakamaz; kendi ağacına mesaj bırakılamaz', async () => {
    const owner = await registerVerified(app, 'engel@ornek.com', 'Engel');
    const t = await owner.post('/api/v1/trees', { ...base, title: 'Huzur', privacy: 'unlisted' });
    const slug = t.json.tree.slug;
    const sender = await registerVerified(app, 'rahatsiz@ornek.com', 'Rahatsız');
    const m = await sender.post(`/api/v1/trees/${slug}/messages`, { kind: 'note', content: 'merhaba', anonymous: true, ornament: { catalogId: 'orn_star_mini' } });
    assert.equal(m.status, 201);
    assert.equal((await owner.post('/api/v1/blocks', { messageId: m.json.id })).status, 201);
    const again = await sender.post(`/api/v1/trees/${slug}/messages`, { kind: 'note', content: 'tekrar', anonymous: true, ornament: { catalogId: 'orn_star_mini' } });
    assert.equal(again.status, 403);
    const own = await owner.post(`/api/v1/trees/${slug}/messages`, { kind: 'note', content: 'ben', anonymous: true, ornament: { catalogId: 'orn_star_mini' } });
    assert.equal(own.json.error.code, 'OWN_TREE');
  });

  test('notlar 280 karakteri aşamaz; aynı ağaca kısa sürede çok mesaj bırakılamaz', async () => {
    const owner = await registerVerified(app, 'hiz@ornek.com', 'Hız');
    const t = await owner.post('/api/v1/trees', { ...base, title: 'Hız', privacy: 'unlisted' });
    const slug = t.json.tree.slug;
    const g = await registerVerified(app, 'hizli@ornek.com', 'Hızlı');
    const long = await g.post(`/api/v1/trees/${slug}/messages`, { kind: 'note', content: 'a'.repeat(300), anonymous: true, ornament: { catalogId: 'orn_star_mini' } });
    assert.equal(long.status, 400);
    const codes: number[] = [];
    for (let i = 0; i < 6; i++) codes.push((await g.post(`/api/v1/trees/${slug}/messages`, { kind: 'note', content: `mesaj ${i}`, anonymous: true, ornament: { catalogId: 'orn_star_mini' } })).status);
    assert.ok(codes.includes(429), `beklenen 429, gelen: ${codes.join(',')}`);
  });

  test('hesap silme ağaçları ve verileri kaldırır', async () => {
    const c = await registerVerified(app, 'silinecek@ornek.com', 'Silinecek');
    const t = await c.post('/api/v1/trees', { ...base, title: 'Geçici', privacy: 'public' });
    const r = await c.del('/api/v1/users/me', { password: 'kuzey-isigi-2026', confirm: 'sil' });
    assert.equal(r.status, 200);
    assert.equal((await app.client().get(`/api/v1/trees/${t.json.tree.slug}`)).status, 404);
    assert.equal((await app.client().post('/api/v1/auth/login', { email: 'silinecek@ornek.com', password: 'kuzey-isigi-2026' })).status, 401);
  });
});
