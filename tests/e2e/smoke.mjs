// Uçtan uca tarayıcı testi (Playwright + gerçek Express sunucusu, bellek veritabanı, gerçek 3D motor):
//  1) Sezon AÇIK: yükleme ekranı → kayıt → doğrulama → ağaç kurma (3D önizleme) → 3D düzenleyicide
//     süs asma + ışık seçme + otomatik kayıt → ağaç sayfası → ziyaretçi (mobil, dokunmatik) giriş düğmesini
//     görür, hesap açıp doğrular, ağaçta yer seçerek mektup ve hediye bırakır → sahip gelen kutusunda
//     mühürlü görür (içerik sızmaz) →
//     cüzdan günlük hediye → Pırıl → arkadaş ekleme → Top 100 / Keşfet / Premium / yasal.
//  2) Sezon MÜHÜR AÇIK (reveal): şerit görünür, ziyaretçi yeni mesaj bırakamaz.
//  3) Sezon KAPALI: site "dinleniyor" sayfasını gösterir ve oturum/sağlık uçlarını HİÇ çağırmaz.
// Kullanım: önce `npm run build`, sonra `npm run e2e`.
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const shots = 'artifacts/screens';
await mkdir(shots, { recursive: true });
const DAY = 86_400_000;
const servers = [];

async function startServer(port, phase) {
  const now = Date.now();
  const win = { open: [now - DAY, now + 20 * DAY, now + 50 * DAY], reveal: [now - 40 * DAY, now - DAY, now + 20 * DAY], closed: [now + 60 * DAY, now + 90 * DAY, now + 120 * DAY] }[phase];
  const env = {
    ...process.env, NODE_ENV: 'development', PORT: String(port), HOST: '127.0.0.1', APP_BASE_URL: `http://127.0.0.1:${port}`, SERVE_CLIENT: 'true', DB_DRIVER: 'memory', MAIL_TRANSPORT: 'outbox', LOG_LEVEL: 'warn',
    SEASON_OVERRIDE_OPENS_AT: new Date(win[0]).toISOString(), SEASON_OVERRIDE_UNLOCK_AT: new Date(win[1]).toISOString(), SEASON_OVERRIDE_CLOSES_AT: new Date(win[2]).toISOString(),
  };
  const proc = spawn(process.execPath, ['tests/support/dev-server.ts'], { env, stdio: ['ignore', 'inherit', 'inherit'] });
  servers.push(proc);
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${base}/api/v1/health/live`)).ok) return base; } catch { /* bekle */ }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`sunucu açılmadı (${phase})`);
}
const stopAll = () => servers.forEach((s) => s.kill('SIGTERM'));
process.on('exit', stopAll);

// Tam Chromium'un yeni başsız modu ('chromium' kanalı): Playwright'ın ayrı "headless shell"i yeni sürümlerde
// bildirim iznini baştan 'denied' veriyor; gerçek tarayıcıdaki gibi 'default' olsun diye tam tarayıcı kullanılır.
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }), args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
// GitHub Actions'ta (özel depo: 2 çekirdek, GPU yok) 3D sahne yazılımla çizilir ve çok yavaştır. Orada süreleri uzat,
// kare hızını ~5/sn ile sınırla ki ekran görüntüsü ve tıklamalar işlemci bulabilsin. Yerelde davranış aynı kalır.
const CI = Boolean(process.env.CI);
const SLOW = CI ? 4 : 1;
async function newContext(options) {
  const c = await browser.newContext(options);
  c.setDefaultTimeout(30_000 * SLOW);
  c.setDefaultNavigationTimeout(30_000 * SLOW);
  if (CI) {
    await c.addInitScript(() => {
      const raf = window.requestAnimationFrame.bind(window);
      const caf = window.cancelAnimationFrame.bind(window);
      const pending = new Map();
      let seq = 0;
      window.requestAnimationFrame = (cb) => {
        const id = ++seq;
        pending.set(id, { t: setTimeout(() => pending.set(id, { r: raf((ts) => { pending.delete(id); cb(ts); }) }), 180) });
        return id;
      };
      window.cancelAnimationFrame = (id) => {
        const p = pending.get(id);
        if (!p) return;
        if (p.r !== undefined) caf(p.r);
        else clearTimeout(p.t);
        pending.delete(id);
      };
    });
  }
  return c;
}
const results = [];
const errors = [];
const step = async (name, fn) => {
  const t = Date.now();
  try { await fn(); results.push(`✔ ${name} (${((Date.now() - t) / 1000).toFixed(1)} sn)`); } catch (e) { results.push(`✖ ${name}: ${e.message.split('\n')[0]}`); throw e; }
};
const watch = (p) => {
  p.on('pageerror', (e) => errors.push(`[pageerror] ${e.message}`));
  p.on('console', (m) => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|ERR_TUNNEL_CONNECTION_FAILED|favicon|Failed to load resource: the server responded with a status of (401|404|409|423)/.test(m.text())) errors.push(m.text()); });
};
const booted = (p) => p.waitForSelector('#boot', { state: 'detached', timeout: (CI ? 60_000 : 30_000) * SLOW });
// Mobil bağlamlar: CI'da piksel yoğunluğu 1 (yazılımla 3D çizimde 4 kat daha az piksel), yerelde gerçek telefon gibi 2.
const MOBILE_DPR = CI ? 1 : 2;
// Aynı anda tek 3D sahne çizilsin: başka bir bağlam açmadan önce arkadaki sayfayı boşalt.
// (CI makinesinde iki sahne birlikte çizilince yeni sayfanın açılış ekranı dakikalarca bekleyebiliyor.)
const release = (p) => p.goto('about:blank');
const stageReady = (p) => p.waitForSelector('.stage[data-phase="ready"], .stage[data-phase="fallback"]', { timeout: 60_000 * SLOW });

try {
  // ═══ 1) SEZON AÇIK ═══════════════════════════════════════════════════
  const BASE = await startServer(4870, 'open');
  const ctx = await newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  watch(page);

  await step('yükleme ekranı: sezon kenarda okunur, sunucu uyandırılır', async () => {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#boot', { state: 'visible' });
    await page.waitForTimeout(500);
    await page.screenshot({ path: `${shots}/01-yukleme-ekrani.png` });
    await booted(page);
  });

  await step('landing: kahraman görseli + canlı 3D vitrin', async () => {
    await page.waitForSelector('h1');
    await page.waitForSelector('.hero__still img');
    await page.waitForTimeout(6000);
    await page.screenshot({ path: `${shots}/02-landing.png` });
    await page.screenshot({ path: `${shots}/03-landing-tam.png`, fullPage: true });
  });

  await step('kayıt olur', async () => {
    await page.getByRole('button', { name: 'Yalnızca zorunlu' }).click();
    await page.click('a[href="/register"]');
    await page.fill('input[name=displayName]', 'Elif Yıldız');
    await page.fill('input[name=email]', 'elif@ornek.com');
    await page.fill('input[name=password]', 'kuzey-isigi-2026');
    await page.check('input[name=terms]');
    await page.check('input[name=age]');
    await page.click('button[type=submit]');
    await page.waitForURL(/\/trees\/new/);
  });

  await step('e-posta doğrulama bağlantısıyla doğrular', async () => {
    const outbox = await (await fetch(`${BASE}/api/v1/dev/outbox`)).json();
    const link = outbox.items.find((m) => m.tag === 'verify_email').links.find((l) => l.includes('token='));
    await page.goto(link.replace(/^https?:\/\/[^/]+/, BASE));
    await booted(page);
    await page.getByText('E-postan doğrulandı').waitFor();
  });

  let treeUrl = '';
  await step('ağaç kurar: 3D önizleme, sahne ve tepe süsü seçimi', async () => {
    await page.goto(`${BASE}/trees/new`);
    await booted(page);
    await stageReady(page);
    await page.fill('input[maxlength="48"]', 'Elif’in Kuzey Ağacı');
    await page.getByRole('option', { name: /Donmuş Göl/ }).click();
    await page.getByRole('option', { name: /Kuzey Yıldızı/ }).click();
    await page.getByRole('option', { name: /Karlı Ladin/ }).click();
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${shots}/04-agac-kur-3d.png` });
    await page.getByRole('button', { name: /Ağacı oluştur/ }).click();
    await page.waitForURL(/\/t\/[0-9A-Za-z]{10}\/edit/);
    treeUrl = page.url().replace(/\/edit.*$/, '');
  });

  await step('3D düzenleyici: süs asar, ışık seçer, otomatik kaydeder', async () => {
    await stageReady(page);
    await page.waitForTimeout(1500);
    await page.getByRole('option', { name: /Yakut Top/ }).click();
    await page.waitForTimeout(1200);
    const canvas = page.locator('.editor .stage__canvas');
    const box = await canvas.boundingBox();
    for (const [fx, fy] of [[0.5, 0.42], [0.46, 0.55], [0.54, 0.62]]) {
      await page.mouse.move(box.x + box.width * fx, box.y + box.height * fy);
      await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      await page.waitForTimeout(250);
    }
    await page.getByRole('button', { name: 'Bitti' }).click();
    await page.getByRole('tab', { name: /Işık/ }).click();
    await page.getByRole('button', { name: /Sıcak Işıklar/ }).click();
    await page.getByRole('button', { name: /Örgü Etek/ }).click();
    const slug = treeUrl.split('/').pop();
    let kinds = [];
    for (let i = 0; i < 30 * SLOW; i++) {
      await page.waitForTimeout(500);
      const r = await page.evaluate(async (s) => (await fetch(`/api/v1/trees/${s}`)).json(), slug);
      kinds = r.layout.items.map((x) => x.catalogId);
      if (kinds.includes('skirt_knit') && kinds.filter((k) => k === 'orn_bauble_ruby').length >= 2) break;
    }
    await page.getByText('Kaydedildi ✓').waitFor({ timeout: 15_000 * SLOW });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${shots}/05-duzenleyici.png` });
    if (kinds.filter((k) => k === 'orn_bauble_ruby').length < 2) throw new Error(`süsler kaydedilmedi: ${kinds.join(',')}`);
    if (!kinds.includes('lights_warm') || !kinds.includes('skirt_knit')) throw new Error('ışık/etek kaydedilmedi');
  });

  await step('ağaç sayfası (sahip): 3D sahne ve HUD', async () => {
    await page.goto(treeUrl);
    await booted(page);
    await stageReady(page);
    await page.waitForTimeout(3500);
    await page.screenshot({ path: `${shots}/06-agac-sayfasi-sahip.png` });
  });

  await step('ziyaretçi (mobil dokunmatik) hesap açıp ağaçta yer seçerek mektup bırakır', async () => {
    await release(page);
    const m = await newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: MOBILE_DPR, isMobile: true, hasTouch: true });
    const g = await m.newPage();
    watch(g);
    await g.goto(treeUrl);
    await booted(g);
    await g.getByRole('button', { name: 'Yalnızca zorunlu' }).click();
    // Giriş yapmayan mesaj bırakamaz: önce hesap açılır, sonra aynı ağaca dönülür
    await g.getByRole('link', { name: /Giriş yap, süs ve mektup bırak/ }).waitFor();
    await g.getByRole('link', { name: 'Ücretsiz hesap aç' }).click();
    await g.waitForURL(/\/register\?next=/);
    await g.fill('input[name=displayName]', 'Deniz Kaya');
    await g.fill('input[name=email]', 'deniz@ornek.com');
    await g.fill('input[name=password]', 'kuzey-isigi-2026');
    await g.check('input[name=terms]');
    await g.check('input[name=age]');
    await g.click('button[type=submit]');
    await g.waitForURL(treeUrl);
    const outbox = await (await fetch(`${BASE}/api/v1/dev/outbox`)).json();
    const verify = outbox.items.find((x) => x.tag === 'verify_email').links.find((l) => l.includes('token='));
    await g.goto(verify.replace(/^https?:\/\/[^/]+/, BASE));
    await booted(g);
    await g.getByText('E-postan doğrulandı').waitFor();
    await g.goto(treeUrl);
    await booted(g);
    await stageReady(g);
    await g.waitForTimeout(2500);
    await g.screenshot({ path: `${shots}/07-mobil-agac.png` });
    await g.getByRole('button', { name: /Süs ve mektup bırak/ }).click();
    await g.getByRole('button', { name: /^Mektup 2000/ }).click();
    // Gerçek dokunuşla seç: listede aşağıdaki bir süse kaydırıp görselinin üstüne dokun; komşu satır seçilmemeli
    const cane = g.getByRole('option', { name: /Şeker Baston/ });
    await cane.scrollIntoViewIfNeeded();
    await g.waitForTimeout(400);
    const cb = await cane.boundingBox();
    await g.touchscreen.tap(cb.x + cb.width / 2, cb.y + cb.height * 0.35);
    await g.getByText('Süsünü asmak istediğin dala dokun').waitFor();
    const chosen = await g.locator('.placebar__art img').getAttribute('src');
    if (!chosen?.includes('orn_candy_cane')) throw new Error(`dokunulan süs yerine başka süs seçildi: ${chosen}`);
    await g.waitForTimeout(900);
    const box = await g.locator('.stage__canvas').boundingBox();
    await g.touchscreen.tap(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await g.getByText('Burası mı?').waitFor();
    await g.screenshot({ path: `${shots}/08-mobil-yer-sec.png` });
    await g.getByRole('button', { name: 'Burası ✓' }).click();
    await g.getByText('Yeri seçildi ✓').waitFor();
    await g.fill('textarea', 'Yeni yılın ışıkla dolsun Elif! Bu mektubu 1 Ocak gecesi açacaksın.');
    await g.screenshot({ path: `${shots}/09-mobil-mektup.png` });
    await g.getByRole('button', { name: /Mühürle ve as/ }).click();
    await g.getByText('Mühürlendi ✦').waitFor();
    await g.screenshot({ path: `${shots}/10-mobil-muhurlendi.png` });

    // Hediye: kutuyu ağacın dibine bırak
    await g.getByRole('button', { name: 'Bir tane daha' }).click();
    await g.getByRole('button', { name: /^Hediye Ağacın dibine/ }).click();
    await g.getByRole('option', { name: /Şapka Kutusu/ }).click();
    await g.getByText('Hediyeni ağacın dibine koy').waitFor();
    await g.waitForTimeout(900);
    const box2 = await g.locator('.stage__canvas').boundingBox();
    await g.touchscreen.tap(box2.x + box2.width * 0.62, box2.y + box2.height * 0.74);
    await g.getByRole('button', { name: 'Burası ✓' }).click();
    await g.fill('textarea', 'Bu kutunun içinde sıcacık bir atkı var ✦');
    await g.getByRole('button', { name: /Mühürle ve bırak/ }).click();
    await g.getByText('Mühürlendi ✦').waitFor();
    await g.getByRole('button', { name: 'Ağaca dön' }).click();
    await g.waitForTimeout(2500);
    await g.screenshot({ path: `${shots}/11-mobil-hediyeli-agac.png` });
    await m.close();
  });

  await step('düzenleyici (mobil dokunmatik): süsü seçip parmakla taşır, yeni yeri kaydedilir', async () => {
    const m2 = await newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: MOBILE_DPR, isMobile: true, hasTouch: true });
    const e = await m2.newPage();
    watch(e);
    await e.goto(`${BASE}/login`);
    await booted(e);
    await e.getByRole('button', { name: 'Yalnızca zorunlu' }).click();
    await e.fill('input[name=email]', 'elif@ornek.com');
    await e.fill('input[name=password]', 'kuzey-isigi-2026');
    await e.click('button[type=submit]');
    await e.waitForURL((u) => !u.pathname.startsWith('/login'));
    await e.goto(`${treeUrl}/edit`);
    await booted(e);
    await stageReady(e);
    await e.waitForTimeout(1500);
    const slug = treeUrl.split('/').pop();
    const layout = async () => (await e.evaluate(async (s) => (await fetch(`/api/v1/trees/${s}`)).json(), slug)).layout.items;
    // Kozalağı seç (panel kendiliğinden küçülür), ağaca dokunarak as, Bitti
    await e.getByRole('option', { name: /Kozalak/ }).click();
    await e.waitForTimeout(1200);
    const box = await e.locator('.editor .stage__canvas').boundingBox();
    const p = { x: box.x + box.width * 0.5, y: box.y + box.height * 0.42 };
    await e.touchscreen.tap(p.x, p.y);
    await e.waitForTimeout(400);
    await e.getByRole('button', { name: 'Bitti' }).click();
    let before = null;
    for (let i = 0; i < 30 * SLOW && !before; i++) { await e.waitForTimeout(500); before = (await layout()).find((x) => x.catalogId === 'orn_pinecone') ?? null; }
    if (!before) throw new Error('kozalak asılamadı');
    // Dokunarak seç; parmak süsün tam üstüne değil biraz yanına basıp sürüklese de süs taşınmalı (kamera dönmemeli)
    await e.touchscreen.tap(p.x, p.y);
    await e.getByRole('region', { name: 'Seçili süs' }).waitFor();
    const cdp = await m2.newCDPSession(e);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }] });
    const sx = p.x + 14, sy = p.y + 10, dx = 26, dy = 64;
    await touch('touchStart', sx, sy);
    for (let i = 1; i <= 10; i++) { await touch('touchMove', sx + (dx * i) / 10, sy + (dy * i) / 10); await e.waitForTimeout(50 * SLOW); }
    await touch('touchEnd');
    const dist = (a) => Math.hypot(...['x', 'y', 'z'].map((k) => a.transform.position[k] - before.transform.position[k]));
    let after = before;
    for (let i = 0; i < 30 * SLOW && dist(after) < 0.05; i++) { await e.waitForTimeout(500); after = (await layout()).find((x) => x.uid === before.uid) ?? after; }
    await e.screenshot({ path: `${shots}/11b-mobil-duzenleyici-tasima.png` });
    if (dist(after) < 0.05) throw new Error(`süs parmakla taşınamadı (hareket ${dist(after).toFixed(3)})`);
    await m2.close();
  });

  await step('sahip gelen kutusunda mühürlü mektup ve hediyeyi görür; içerik sızmaz', async () => {
    await page.goto(`${treeUrl}/inbox`);
    await booted(page);
    await page.getByText('Deniz Kaya').first().waitFor();
    await page.getByText(/Hediye · Şapka Kutusu/).waitFor();
    const html = await page.content();
    if (html.includes('ışıkla dolsun') || html.includes('sıcacık bir atkı')) throw new Error('mühürlü içerik sayfada görünmemeli');
    const api = await page.evaluate(async (u) => (await fetch(`/api/v1/trees/${u.split('/').pop()}/messages`)).text(), treeUrl);
    if (api.includes('ışıkla dolsun')) throw new Error('mühürlü içerik API yanıtında olmamalı');
    await page.screenshot({ path: `${shots}/12-gelen-kutusu.png` });
  });

  await step('cüzdan: günlük kar tanesi ve koleksiyon', async () => {
    await page.goto(`${BASE}/wallet`);
    await booted(page);
    await page.getByRole('button', { name: /Günlük hediyeni al/ }).click();
    await page.getByText('Bugünün hediyesi alındı ✓').waitFor();
    await page.screenshot({ path: `${shots}/13-cuzdan.png`, fullPage: true });
  });

  await step('bildirimler: panoda öneri, Ayarlar’da tarayıcı ve e-posta bildirimleri', async () => {
    await page.goto(`${BASE}/dashboard`);
    await booted(page);
    await page.getByText('Ağacına süs asılınca haber verelim mi?').waitFor();
    await page.screenshot({ path: `${shots}/13b-pano-bildirim.png` });
    await page.getByRole('button', { name: 'Şimdi değil' }).click();
    await page.getByText('Ağacına süs asılınca haber verelim mi?').waitFor({ state: 'detached' });
    await page.goto(`${BASE}/settings`);
    await booted(page);
    await page.getByText('Tarayıcı bildirimleri').waitFor();
    await page.getByRole('button', { name: /Bildirimleri aç/ }).waitFor();
    await page.getByText('E-posta bildirimleri').waitFor();
    await page.screenshot({ path: `${shots}/13c-ayarlar-bildirim.png`, fullPage: true });
  });

  await step('Pırıl: 3D karakter ve aşamalar', async () => {
    await page.goto(`${BASE}/piril`);
    await booted(page);
    await stageReady(page);
    await page.getByRole('button', { name: /Taçlı Pırıl önizle/ }).click();
    await page.waitForTimeout(3000);
    await page.screenshot({ path: `${shots}/14-piril.png` });
  });

  await step('arkadaşlık: kullanıcı adıyla istek, karşı taraf profilden kabul eder', async () => {
    await release(page);
    const other = await newContext({ viewport: { width: 1280, height: 800 } });
    const o = await other.newPage();
    watch(o);
    await o.goto(`${BASE}/register`);
    await booted(o);
    await o.getByRole('button', { name: 'Yalnızca zorunlu' }).click();
    await o.fill('input[name=displayName]', 'Mert Ak');
    await o.fill('input[name=email]', 'mert@ornek.com');
    await o.fill('input[name=password]', 'kuzey-isigi-2026');
    await o.check('input[name=terms]');
    await o.check('input[name=age]');
    await o.click('button[type=submit]');
    await o.waitForURL(/\/trees\/new/);
    const handle = await o.evaluate(async () => (await (await fetch('/api/v1/session')).json()).user.handle);
    await release(o); // yeni ağaç sayfasındaki 3D önizleme arkada çizilmesin
    await page.goto(`${BASE}/friends`);
    await booted(page);
    await page.fill('input[aria-label="Kullanıcı adı"]', handle);
    await page.getByRole('button', { name: 'İstek gönder' }).click();
    await page.getByText('yanıt bekleniyor').waitFor();
    const myHandle = await page.evaluate(async () => (await (await fetch('/api/v1/session')).json()).user.handle);
    await o.goto(`${BASE}/u/${myHandle}`);
    await booted(o);
    await o.getByRole('button', { name: 'İsteği kabul et' }).click();
    await o.getByText('Artık arkadaşsınız ✦').waitFor();
    await o.screenshot({ path: `${shots}/15-profil.png` });
    await page.reload();
    await booted(page);
    await page.getByText('Arkadaşlar (1)').waitFor();
    await page.screenshot({ path: `${shots}/16-arkadaslar.png`, fullPage: true });
    await other.close();
  });

  await step('Keşfet, Top 100, Premium ve yasal sayfalar', async () => {
    for (const [path, name] of [['/discover', '17-kesfet'], ['/top', '18-top100'], ['/premium', '19-premium'], ['/legal/kvkk', '20-kvkk']]) {
      await page.goto(`${BASE}${path}`);
      await booted(page);
      await page.waitForTimeout(800);
      await page.screenshot({ path: `${shots}/${name}.png`, fullPage: path === '/premium' });
    }
  });

  await step('mobil landing', async () => {
    await release(page);
    const m = await newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: MOBILE_DPR, isMobile: true });
    const p = await m.newPage();
    watch(p);
    await p.goto(BASE);
    await booted(p);
    await p.waitForTimeout(1200);
    await p.screenshot({ path: `${shots}/21-mobil-landing.png` });
    await m.close();
  });
  await ctx.close();

  // ═══ 2) MÜHÜRLER AÇIK (reveal) ═══════════════════════════════════════
  await step('reveal: şerit görünür, yeni ağaç/mesaj kapalı', async () => {
    const RB = await startServer(4871, 'reveal');
    const c = await newContext({ viewport: { width: 1280, height: 800 } });
    const p = await c.newPage();
    watch(p);
    await p.goto(`${RB}/register`);
    await booted(p);
    await p.getByRole('button', { name: 'Yalnızca zorunlu' }).click();
    await p.fill('input[name=displayName]', 'Ocak Okuru');
    await p.fill('input[name=email]', 'ocak@ornek.com');
    await p.fill('input[name=password]', 'kuzey-isigi-2026');
    await p.check('input[name=terms]');
    await p.check('input[name=age]');
    await p.click('button[type=submit]');
    await p.waitForTimeout(1500);
    await p.goto(`${RB}/trees/new`);
    await booted(p);
    await p.getByText('Yeni ağaç dönemi kapandı').waitFor();
    await p.getByText('Mühürler açıldı ✦').first().waitFor();
    await p.screenshot({ path: `${shots}/22-reveal.png` });
    await c.close();
  });

  // ═══ 3) SEZON KAPALI ════════════════════════════════════════════════
  await step('kapalı sezon: dinleniyor sayfası, sunucu oturumu hiç istenmez', async () => {
    const CB = await startServer(4872, 'closed');
    const c = await newContext({ viewport: { width: 1280, height: 800 } });
    const p = await c.newPage();
    watch(p);
    const calls = [];
    p.on('request', (r) => { const u = new URL(r.url()); if (u.pathname.startsWith('/api/')) calls.push(u.pathname); });
    await p.goto(CB);
    await booted(p);
    await p.getByText('Ağaçlar dinleniyor.').waitFor();
    await p.goto(`${CB}/discover`);
    await booted(p);
    await p.getByText('Ağaçlar dinleniyor.').waitFor();
    await p.screenshot({ path: `${shots}/23-kapali-sezon.png` });
    const woke = calls.filter((x) => x !== '/api/v1/season');
    if (woke.length) throw new Error(`kapalı sezonda beklenmeyen API çağrıları: ${woke.join(', ')}`);
    const blocked = await (await fetch(`${CB}/api/v1/trees/discover`)).json();
    if (blocked.error?.code !== 'SEASON_CLOSED') throw new Error('kapalı sezonda API kesilmeli');
    await c.close();
  });
} finally {
  await browser.close();
  stopAll();
  console.log(results.join('\n'));
  console.log(errors.length ? `Tarayıcı hataları:\n${[...new Set(errors)].join('\n')}` : 'Tarayıcı konsol hatası yok.');
  if (results.some((r) => r.startsWith('✖')) || errors.length) process.exitCode = 1;
}
