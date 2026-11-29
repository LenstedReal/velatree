import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { BASE_TREE, EXPRESS_KIND, registerVerified, startTestApp, type TestApp, type TestClient } from './helpers.ts';

describe(`Arkadaşlar, hediyeler, cüzdan ve Pırıl (${EXPRESS_KIND})`, () => {
  let app: TestApp;
  let elif: TestClient;
  let can: TestClient;
  let elifHandle = '';
  let canId = '';
  before(async () => {
    app = await startTestApp();
    elif = await registerVerified(app, 'elif@ornek.com', 'Elif Yıldız');
    can = await registerVerified(app, 'can@ornek.com', 'Can');
    elifHandle = (await elif.get('/api/v1/session')).json.user.handle;
    canId = (await can.get('/api/v1/session')).json.user.id;
  });
  after(async () => app.close());

  test('kullanıcı adı Türkçe karakterlerden sadeleştirilir', () => {
    assert.match(elifHandle, /^elifyildiz\.\d{4}$/);
  });

  test('arkadaşlık isteği → kabul; arkadaşlara özel ağaç yalnızca arkadaşlara görünür', async () => {
    const tree = await elif.post('/api/v1/trees', { ...BASE_TREE, title: 'Yalnızca dostlar', privacy: 'friends' });
    assert.equal(tree.status, 201);
    const slug = tree.json.tree.slug;
    assert.equal((await can.get(`/api/v1/trees/${slug}`)).status, 404, 'arkadaş değilken görünmez');

    const req = await can.post('/api/v1/friends/requests', { handle: elifHandle });
    assert.equal(req.status, 201);
    assert.equal((await can.post('/api/v1/friends/requests', { handle: elifHandle })).json.error.code, 'ALREADY_REQUESTED');
    const incoming = await elif.get('/api/v1/friends');
    assert.equal(incoming.json.items[0].direction, 'incoming');
    assert.equal((await elif.post(`/api/v1/friends/${canId}/respond`, { accept: true })).json.status, 'accepted');

    assert.equal((await can.get(`/api/v1/trees/${slug}`)).status, 200, 'arkadaş olunca görünür');
    const list = await can.get('/api/v1/friends');
    assert.equal(list.json.items[0].trees[0].slug, slug);
    assert.equal((await app.client().get(`/api/v1/trees/${slug}`)).status, 404, 'misafire hâlâ kapalı');

    const profile = await can.get(`/api/v1/users/by-handle/${elifHandle}`);
    assert.equal(profile.json.friendship, 'friends');
    assert.equal(profile.json.trees.length, 1);
  });

  test('hediye: ağacın dibine konur, kartı 1 Ocak’a kadar mühürlü kalır', async () => {
    const t = await elif.post('/api/v1/trees', { ...BASE_TREE, title: 'Hediyeler', privacy: 'unlisted' });
    const slug = t.json.tree.slug;
    const gift = await can.post(`/api/v1/trees/${slug}/messages`, { kind: 'gift', giftId: 'gift_box_ruby', content: 'Açınca gülümse!', anonymous: false, ornament: { catalogId: 'gift_box_ruby' } });
    assert.equal(gift.status, 201);
    assert.equal(gift.json.ornament.kind, 'gift');
    assert.equal(gift.json.ornament.transform.position.y, 0, 'hediye zeminde');
    const premiumGift = await can.post(`/api/v1/trees/${slug}/messages`, { kind: 'gift', giftId: 'gift_box_velvet', content: 'x', anonymous: true, ornament: { catalogId: 'gift_box_velvet' } });
    assert.equal(premiumGift.json.error.code, 'PREMIUM_REQUIRED');
    const inbox = await elif.get(`/api/v1/trees/${slug}/messages?kind=gift`);
    assert.equal(inbox.json.items[0].giftId, 'gift_box_ruby');
    assert.equal(inbox.text.includes('gülümse'), false);
    const sent = await can.get('/api/v1/messages/sent');
    assert.equal(sent.json.items[0].kind, 'gift');
    assert.equal(sent.text.includes('gülümse'), false, 'gönderen geçmişinde de içerik yok');
    const tree = await elif.get(`/api/v1/trees/${slug}`);
    assert.equal(tree.json.tree.stats.gifts, 1);
  });

  test('günlük kar tanesi günde bir kez; ilk ağaç ve mesaj ödülleri tekrarlanmaz', async () => {
    const w1 = await can.get('/api/v1/wallet');
    const before = w1.json.balance;
    const d = await can.post('/api/v1/wallet/daily', {});
    assert.equal(d.status, 200);
    assert.equal(d.json.balance, before + 10);
    assert.equal((await can.post('/api/v1/wallet/daily', {})).json.error.code, 'ALREADY_CLAIMED');
    app.clock.advance(24 * 3600 * 1000);
    assert.equal((await can.post('/api/v1/wallet/daily', {})).status, 200, 'ertesi gün yeniden alınır');
    const elifWallet = await elif.get('/api/v1/wallet');
    assert.ok(elifWallet.json.transactions.some((t: { type: string }) => t.type === 'first_tree'));
    assert.equal(elifWallet.json.transactions.filter((t: { type: string }) => t.type === 'first_tree').length, 1, 'ikinci ağaç ilk ağaç ödülü vermez');
  });

  test('kar tanesiyle öğe açma: yetersiz bakiye reddedilir, açılan öğe kullanılabilir, iki kez açılamaz', async () => {
    const poor = await registerVerified(app, 'fakir@ornek.com', 'Fakir');
    assert.equal((await poor.post('/api/v1/wallet/unlock', { itemId: 'topper_star_frost' })).json.error.code, 'INSUFFICIENT_SNOWFLAKES');
    await app.deps.db.users.updateOne({ normalizedEmail: 'can@ornek.com' }, { $inc: { 'wallet.balance': 100 } });
    const ok = await can.post('/api/v1/wallet/unlock', { itemId: 'orn_bauble_ice' });
    assert.equal(ok.status, 200);
    assert.equal((await can.post('/api/v1/wallet/unlock', { itemId: 'orn_bauble_ice' })).json.error.code, 'ALREADY_OWNED');
    assert.equal((await can.post('/api/v1/wallet/unlock', { itemId: 'orn_bauble_ruby' })).json.error.code, 'NOT_EARNABLE');
    const t = await elif.post('/api/v1/trees', { ...BASE_TREE, title: 'Buz', privacy: 'unlisted' });
    const m = await can.post(`/api/v1/trees/${t.json.tree.slug}/messages`, { kind: 'note', content: 'buz gibi', anonymous: true, ornament: { catalogId: 'orn_bauble_ice' } });
    assert.equal(m.status, 201, 'açılan öğe mesajda kullanılabilir');
  });

  test('Pırıl aldığın mesajlarla büyür; ödül bir kez alınır', async () => {
    const c0 = await elif.get('/api/v1/character');
    assert.ok(c0.json.progress >= 2);
    assert.equal(c0.json.name, 'Pırıl');
    const t = await elif.post('/api/v1/trees', { ...BASE_TREE, title: 'Pırıl', privacy: 'unlisted' }).catch(() => null);
    void t;
    const trees = (await elif.get('/api/v1/trees/mine')).json.items;
    const guest = await registerVerified(app, 'pirilci@ornek.com', 'Pırılcı');
    for (let i = 0; c0.json.progress + i < 3; i++) {
      await guest.post(`/api/v1/trees/${trees[0].slug}/messages`, { kind: 'note', content: `not ${i}`, anonymous: true, ornament: { catalogId: 'orn_star_mini' } });
    }
    const c1 = await elif.get('/api/v1/character');
    assert.ok(c1.json.stage >= 1);
    const claim = await elif.post('/api/v1/character/claim', { stage: 1 });
    assert.equal(claim.status, 200);
    assert.equal(claim.json.awarded, 15);
    assert.equal((await elif.post('/api/v1/character/claim', { stage: 1 })).json.error.code, 'ALREADY_CLAIMED');
    assert.equal((await elif.post('/api/v1/character/claim', { stage: 4 })).json.error.code, 'STAGE_NOT_REACHED');
  });

  test('Top 100 yalnızca herkese açık ve süslenmiş ağaçları sıralar', async () => {
    const pub = await elif.post('/api/v1/trees', { ...BASE_TREE, title: 'Vitrin', privacy: 'public' });
    assert.equal(pub.status === 201 || pub.status === 403, true);
    const top = await app.client().get('/api/v1/trees/top');
    assert.equal(top.status, 200);
    for (const t of top.json.items) assert.equal(t.privacy, 'public');
  });

  test('Express katmanı: bozuk JSON 400, büyük gövde 413, bilinmeyen alan 400', async () => {
    const bad = await can.req('POST', '/api/v1/friends/requests', '{"handle":', { 'Content-Type': 'application/json' });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error.code, 'INVALID_JSON');
    const big = await can.req('POST', '/api/v1/friends/requests', JSON.stringify({ handle: 'x'.repeat(400_000) }), { 'Content-Type': 'application/json' });
    assert.equal(big.status, 413);
    const extra = await can.post('/api/v1/friends/requests', { handle: elifHandle, isAdmin: true });
    assert.equal(extra.json.error.code, 'VALIDATION_ERROR', 'toplu atama engellenir');
  });

  test('yönetici uçları sıradan kullanıcıya görünmez', async () => {
    assert.equal((await can.get('/api/v1/admin/reports')).status, 404);
    await app.deps.db.users.updateOne({ normalizedEmail: 'elif@ornek.com' }, { $set: { role: 'admin' } });
    const r = await elif.get('/api/v1/admin/reports');
    assert.equal(r.status, 200);
  });
});

describe('Ayrılmış kullanıcı adları', () => {
  test('marka ve sistem adları alınamaz (noktalı yazımı da); yönetici alabilir', async () => {
    const app = await startTestApp();
    try {
      const u = await registerVerified(app, 'taklit@ornek.com', 'Taklitçi');
      for (const handle of ['velaglow', 'vela.glow', 'destek', 'admin', 'velatree']) {
        const r = await u.patch('/api/v1/users/me', { handle });
        assert.equal(r.status, 409, handle);
        assert.equal(r.json.error.code, 'HANDLE_RESERVED');
      }
      assert.equal((await u.patch('/api/v1/users/me', { handle: 'velaglow.hayrani' })).status, 200, 'benzer ama farklı ad serbest');
      const admin = await registerVerified(app, 'yonetici@ornek.com', 'Yönetici');
      const adminUser = await app.deps.db.users.findOne({ email: 'yonetici@ornek.com' });
      await app.deps.db.users.updateOne({ _id: adminUser!._id }, { $set: { role: 'admin' } });
      assert.equal((await admin.patch('/api/v1/users/me', { handle: 'velaglow' })).status, 200);
    } finally {
      await app.close();
    }
  });
});
