// Keşif testi (yerel): tüm sayfaları masaüstü + mobilde, çıkış yapmış / sahip / ziyaretçi olarak ve
// sezonun üç evresinde (açık → mühürler açık → kapalı) dolaşır. Her sayfada konsol hatası, başarısız
// API isteği, yatay taşma, kırık görsel, "undefined/NaN" gibi bozuk metin ve bilinmeyen iç bağlantı arar;
// ekran görüntülerini artifacts/explore'a yazar. Kullanım: önce `npm run build`, sonra
// `node tests/e2e/explore.mjs`. Sonuç: artifacts/explore/bulgular.json
import { spawn } from 'node:child_process';
import { appendFile, mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const OUT = 'artifacts/explore';
await mkdir(OUT, { recursive: true });
const PORT = 4890;
const BASE = `http://127.0.0.1:${PORT}`;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const now = Date.now();
const env = {
  ...process.env, NODE_ENV: 'development', PORT: String(PORT), HOST: '127.0.0.1', APP_BASE_URL: BASE, SERVE_CLIENT: 'true', DB_DRIVER: 'memory', MAIL_TRANSPORT: 'outbox', LOG_LEVEL: 'error', CRON_SECRET: 'qa-cron-secret-1234567890',
  SEASON_OVERRIDE_OPENS_AT: new Date(now - DAY).toISOString(), SEASON_OVERRIDE_UNLOCK_AT: new Date(now + 2 * HOUR).toISOString(), SEASON_OVERRIDE_CLOSES_AT: new Date(now + 10 * DAY).toISOString(),
};
const server = spawn(process.execPath, ['tests/support/qa-server.ts'], { env, stdio: ['ignore', 'inherit', 'inherit'] });
process.on('exit', () => server.kill('SIGTERM'));
for (let i = 0; i < 80; i++) {
  try { if ((await fetch(`${BASE}/api/v1/health/live`)).ok) break; } catch { /* bekle */ }
  await new Promise((r) => setTimeout(r, 200));
}
const advance = async (ms) => (await fetch(`${BASE}/__qa/advance?ms=${ms}`)).json();
const outbox = async () => (await (await fetch(`${BASE}/api/v1/dev/outbox`)).json()).items;

// Tam Chromium'un yeni başsız modu ('chromium' kanalı): Playwright'ın ayrı "headless shell"i yeni sürümlerde
// bildirim iznini baştan 'denied' veriyor; gerçek tarayıcıdaki gibi 'default' olsun diye tam tarayıcı kullanılır.
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chromium' }), args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const findings = [];
const visited = [];
const add = (where, kind, detail) => { findings.push({ where, kind, detail }); void appendFile(`${OUT}/bulgular.log`, `[${kind}] ${where}: ${detail}\n`); };
await writeFile(`${OUT}/bulgular.log`, '');

const ROUTES = [/^\/$/, /^\/discover$/, /^\/top$/, /^\/login$/, /^\/register$/, /^\/forgot-password$/, /^\/reset-password$/, /^\/verify-email$/, /^\/dashboard$/, /^\/trees\/new$/, /^\/t\/[^/]+(\/(inbox|edit))?$/, /^\/u\/[^/]+$/, /^\/friends$/, /^\/sent$/, /^\/wallet$/, /^\/piril$/, /^\/premium$/, /^\/billing\/return$/, /^\/settings$/, /^\/admin$/, /^\/legal\/(terms|privacy|kvkk|cookies|refunds|community|retention)$/, /^\/api\//];

async function context(kind) {
  const c = await browser.newContext(kind === 'mobile' ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width: 1366, height: 820 } });
  c.setDefaultTimeout(45_000);
  await c.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort()); // dış yazı tipleri bu ortamda erişilemez
  const p = await c.newPage();
  p.on('pageerror', (e) => add(p.__label ?? '?', 'pageerror', e.message));
  // Yok sayılanlar: engellenen dış yazı tipleri ve bilerek açılan "bulunamadı" sayfalarının 404'leri (api olarak ayrıca kaydedilir)
  p.on('console', (m) => { if (m.type() === 'error' && !/fonts\.(googleapis|gstatic)|ERR_TUNNEL|ERR_FAILED|favicon|status of 404/.test(m.text())) add(p.__label ?? '?', 'console', m.text().slice(0, 300)); });
  p.on('response', (r) => {
    const u = new URL(r.url());
    if (u.pathname.startsWith('/api/') && r.status() >= 400 && !(r.status() === 401 && u.pathname === '/api/v1/session')) add(p.__label ?? '?', 'api', `${r.status()} ${r.request().method()} ${u.pathname}`);
    if (!u.pathname.startsWith('/api/') && r.status() >= 400) add(p.__label ?? '?', 'asset', `${r.status()} ${u.pathname}`);
  });
  return { c, p };
}

async function audit(p, label, { wait = 1400, full = false } = {}) {
  await p.waitForSelector('#boot', { state: 'detached', timeout: 60_000 }).catch(() => add(label, 'boot', 'açılış ekranı kapanmadı'));
  await p.waitForTimeout(wait);
  const r = await p.evaluate(() => {
    const vw = window.innerWidth;
    const overflow = document.documentElement.scrollWidth - vw;
    const wide = [];
    if (overflow > 1) {
      for (const el of document.querySelectorAll('body *')) {
        const b = el.getBoundingClientRect();
        if (b.width && b.right > vw + 1 && getComputedStyle(el).position !== 'fixed') { wide.push(`${el.tagName.toLowerCase()}.${[...el.classList].join('.')} (${Math.round(b.right)}px)`); if (wide.length >= 4) break; }
      }
    }
    const text = document.body.innerText;
    const bad = [...new Set((text.match(/\b(undefined|NaN|null)\b|\[object [A-Za-z]+\]|Invalid Date|\{\{\w+\}\}/g) ?? []))];
    const images = [...document.images].filter((i) => i.complete && i.naturalWidth === 0 && i.offsetParent).map((i) => i.getAttribute('src'));
    const links = [...document.querySelectorAll('a[href^="/"]')].map((a) => a.getAttribute('href'));
    return { overflow, wide, bad, images, links, title: document.title };
  });
  if (r.overflow > 1) add(label, 'overflow', `${r.overflow}px taşma: ${r.wide.join(', ')}`);
  if (r.bad.length) add(label, 'text', r.bad.join(', '));
  if (r.images.length) add(label, 'image', r.images.join(', '));
  for (const l of new Set(r.links)) { const path = l.split(/[?#]/)[0]; if (!ROUTES.some((re) => re.test(path))) add(label, 'link', l); }
  await p.screenshot({ path: `${OUT}/${label}.png`, fullPage: full });
  visited.push(`${label} · ${r.title}`);
  void appendFile(`${OUT}/bulgular.log`, `✓ ${label}\n`);
  return r;
}
async function go(p, path, label, opts) {
  p.__label = label;
  await p.goto(`${BASE}${path}`, { waitUntil: 'domcontentloaded' });
  return audit(p, label, opts);
}
async function consent(p) { await p.getByRole('button', { name: 'Yalnızca zorunlu' }).click({ timeout: 4000 }).catch(() => {}); }
async function api(p, method, path, body) {
  return p.evaluate(async ({ method, path, body }) => {
    const s = await (await fetch('/api/v1/session')).json().catch(() => ({}));
    const r = await fetch(`/api/v1${path}`, { method, headers: { 'Content-Type': 'application/json', ...(s.csrfToken ? { 'X-CSRF-Token': s.csrfToken } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const t = await r.text();
    let json = null; try { json = JSON.parse(t); } catch { /* metin */ }
    return { status: r.status, json };
  }, { method, path, body });
}
async function signup(p, name, email) {
  const r = await api(p, 'POST', '/auth/register', { displayName: name, email, password: 'kuzey-isigi-2026', acceptTerms: true, ageConfirmed: true });
  if (r.status !== 201 && r.status !== 200) throw new Error(`kayıt ${email}: ${r.status} ${JSON.stringify(r.json)}`);
  return r.json;
}
async function verify(p, email) {
  const mail = (await outbox()).find((m) => m.to === email && m.tag === 'verify_email');
  const token = new URL(mail.links.find((l) => l.includes('token='))).searchParams.get('token');
  const r = await api(p, 'POST', '/auth/verify-email', { token });
  if (r.status !== 200) throw new Error(`doğrulama ${email}: ${r.status}`);
}

try {
  // ═══ AÇIK SEZON ═══
  const out = await context('desktop');
  const outM = await context('mobile');
  await go(out.p, '/', 'acik-cikis-masaustu-landing', { wait: 3000, full: true });
  await consent(out.p);
  await go(outM.p, '/', 'acik-cikis-mobil-landing', { wait: 2500, full: true });
  await consent(outM.p);

  // Sahip (masaüstü) ve ziyaretçi (mobil) hesapları + veri
  const own = await context('desktop');
  const ownM = await context('mobile');
  await own.p.goto(BASE); await own.p.waitForSelector('#boot', { state: 'detached' }); await consent(own.p);
  await signup(own.p, 'Elif Yıldız', 'elif@ornek.com');
  await verify(own.p, 'elif@ornek.com');
  const tree = (await api(own.p, 'POST', '/trees', { title: 'Elif’in Kuzey Ağacı', modelId: 'tree_nordic_fir', sceneId: 'aurora', topperId: 'topper_star_classic', privacy: 'public', allowMessages: true, allowOrnaments: true })).json.tree;
  const slug = tree.slug;
  const ownerHandle = (await api(own.p, 'GET', '/session')).json.user.handle;
  // Aynı oturum çerezi mobil sahip bağlamına da (cookie kopyası)
  await ownM.c.addCookies(await own.c.cookies());

  const vis = await context('mobile');
  await vis.p.goto(BASE); await vis.p.waitForSelector('#boot', { state: 'detached' }); await consent(vis.p);
  await signup(vis.p, 'Deniz Kaya', 'deniz@ornek.com');
  // Doğrulanmamış ziyaretçi ağaçta ne görür?
  await go(vis.p, `/t/${slug}`, 'acik-ziyaretci-dogrulanmamis-agac', { wait: 3500 });
  await verify(vis.p, 'deniz@ornek.com');
  const sent = [];
  for (const body of [
    { kind: 'letter', content: 'Yeni yılın ışıkla dolsun Elif! Bu mektubu 1 Ocak gecesi açacaksın.', ornament: { catalogId: 'orn_bauble_ruby' } },
    { kind: 'note', content: 'Mutlu yıllar ✦', ornament: { catalogId: 'orn_bauble_ruby' } },
    { kind: 'gift', giftId: 'gift_box_ruby', content: 'Bu kutunun içinde sıcacık bir atkı var ✦', ornament: { catalogId: 'gift_box_ruby' } },
  ]) { const r = await api(vis.p, 'POST', `/trees/${slug}/messages`, body); sent.push(r.status); if (r.status !== 201) add('veri', 'api', `mesaj ${body.kind}: ${r.status} ${JSON.stringify(r.json)}`); }

  // Çıkış yapmış ziyaretçi sayfaları (QA_SKIP_PUBLIC=1 ile atlanır)
  if (!process.env.QA_SKIP_PUBLIC) for (const [path, name] of [['/discover', 'kesfet'], ['/top', 'top100'], ['/premium', 'premium'], ['/login', 'giris'], ['/register', 'kayit'], ['/forgot-password', 'sifremi-unuttum'], ['/reset-password', 'sifre-sifirla-belirtecsiz'], ['/verify-email', 'dogrula-belirtecsiz'], ['/legal/terms', 'yasal-kosullar'], ['/legal/privacy', 'yasal-gizlilik'], ['/legal/kvkk', 'yasal-kvkk'], ['/legal/cookies', 'yasal-cerez'], ['/legal/refunds', 'yasal-iade'], ['/legal/community', 'yasal-topluluk'], ['/legal/retention', 'yasal-saklama'], ['/olmayan-sayfa', '404'], ['/dashboard', 'pano-girissiz'], ['/settings', 'ayarlar-girissiz'], [`/t/${slug}`, 'agac-girissiz'], [`/u/${ownerHandle}`, 'profil-girissiz'], ['/t/yokboyleagac', 'agac-yok']]) {
    await go(out.p, path, `acik-cikis-masaustu-${name}`, { wait: path.startsWith('/t/') ? 2500 : 700 });
    await go(outM.p, path, `acik-cikis-mobil-${name}`, { wait: path.startsWith('/t/') ? 2500 : 700 });
  }

  // Sahip sayfaları
  for (const [path, name, wait] of [['/dashboard', 'pano', 1500], ['/trees/new', 'yeni-agac', 3500], [`/t/${slug}`, 'agac', 3500], [`/t/${slug}/edit`, 'duzenleyici', 3500], [`/t/${slug}/inbox`, 'gelen-kutusu', 1200], ['/sent', 'gonderdiklerim', 1000], ['/wallet', 'cuzdan', 1000], ['/piril', 'piril', 3500], ['/friends', 'arkadaslar', 1000], ['/settings', 'ayarlar', 1500], ['/premium', 'premium', 1000], [`/u/${ownerHandle}`, 'profil-kendi', 1000], ['/admin', 'yonetim-yetkisiz', 1000], ['/billing/return?status=failed', 'odeme-basarisiz', 800], ['/billing/return?sku=deluxe_monthly', 'odeme-bekleniyor', 1500], ['/login', 'giris-zaten-girisli', 1000], ['/register', 'kayit-zaten-girisli', 1000]]) {
    await go(own.p, path, `acik-sahip-masaustu-${name}`, { wait, full: ['/settings', '/dashboard', '/wallet'].includes(path) });
    await go(ownM.p, path, `acik-sahip-mobil-${name}`, { wait, full: ['/settings', '/dashboard'].includes(path) });
  }
  // Ziyaretçi sayfaları (doğrulanmış, mobil)
  for (const [path, name, wait] of [[`/t/${slug}`, 'agac', 3500], ['/sent', 'gonderdiklerim', 1000], ['/dashboard', 'pano', 1500], [`/u/${ownerHandle}`, 'profil', 1000]]) {
    await go(vis.p, path, `acik-ziyaretci-mobil-${name}`, { wait });
  }
  // Ziyaretçi: mektup bırakma penceresi ve uzun mektuptan nota geçiş
  vis.p.__label = 'acik-ziyaretci-composer';
  await vis.p.goto(`${BASE}/t/${slug}`); await vis.p.waitForSelector('#boot', { state: 'detached' });
  await vis.p.waitForSelector('.stage[data-phase="ready"], .stage[data-phase="fallback"]', { timeout: 60_000 });
  await vis.p.getByRole('button', { name: /Süs ve mektup bırak/ }).click();
  await vis.p.getByRole('button', { name: /^Mektup 2000/ }).click();
  await vis.p.getByRole('option', { name: /Altın Top/ }).click();
  await vis.p.getByRole('button', { name: 'Rastgele as' }).click();
  await vis.p.fill('textarea', 'Ç'.repeat(400));
  await vis.p.getByRole('button', { name: 'Kısa not' }).click();
  await vis.p.waitForTimeout(400);
  await vis.p.screenshot({ path: `${OUT}/acik-ziyaretci-composer-uzun-not.png` });
  const noteSubmitDisabled = await vis.p.getByRole('button', { name: /Mühürle ve as/ }).isDisabled();
  if (!noteSubmitDisabled) add('acik-ziyaretci-composer', 'logic', '280 karakteri aşan notta gönder düğmesi açık kalıyor (sunucu reddedecek)');
  await vis.p.keyboard.press('Escape');

  // Akışlar: şifremi unuttum → sıfırla → yeni şifreyle giriş
  const fl = await context('desktop');
  await fl.p.goto(BASE); await fl.p.waitForSelector('#boot', { state: 'detached' }); await consent(fl.p);
  await signup(fl.p, 'Mert Ak', 'mert@ornek.com');
  await api(fl.p, 'POST', '/auth/logout', {});
  const fp = await api(fl.p, 'POST', '/auth/forgot-password', { email: 'mert@ornek.com' });
  if (fp.status >= 400) add('akis-sifremi-unuttum', 'api', `${fp.status} ${JSON.stringify(fp.json)}`);
  const reset = (await outbox()).find((m) => m.to === 'mert@ornek.com' && /reset/.test(m.tag));
  if (!reset) add('akis-sifremi-unuttum', 'logic', 'sıfırlama e-postası gitmedi');
  else {
    fl.p.__label = 'akis-sifre-sifirla';
    await fl.p.goto(reset.links.find((l) => l.includes('token=')).replace(/^https?:\/\/[^/]+/, BASE));
    await audit(fl.p, 'akis-sifre-sifirla-form', { wait: 600 });
    await fl.p.fill('input[name=password]', 'yeni-kuzey-isigi-2026');
    await fl.p.fill('input[name=confirm]', 'yeni-kuzey-isigi-2026');
    await fl.p.getByRole('button', { name: 'Şifremi güncelle' }).click();
    await fl.p.getByText('Şifren güncellendi.').waitFor().catch(() => add('akis-sifre-sifirla', 'logic', 'şifre güncellenemedi'));
    const login = await api(fl.p, 'POST', '/auth/login', { email: 'mert@ornek.com', password: 'yeni-kuzey-isigi-2026' });
    if (login.status !== 200) add('akis-sifre-sifirla', 'logic', `yeni şifreyle giriş olmadı: ${login.status}`);
  }
  // Hesap silme (şifreli hesap)
  await go(fl.p, '/settings', 'akis-ayarlar-mert', { wait: 1000 });
  await fl.p.getByRole('button', { name: 'Hesabımı sil' }).click();
  await fl.p.fill('input[name=password]', 'yeni-kuzey-isigi-2026');
  await fl.p.fill('input[name=confirm]', 'SİL');
  await fl.p.screenshot({ path: `${OUT}/akis-hesap-sil-pencere.png` });
  await fl.p.getByRole('button', { name: 'Hesabımı kalıcı olarak sil' }).click();
  await fl.p.waitForURL(`${BASE}/`).catch(() => add('akis-hesap-sil', 'logic', 'silme sonrası ana sayfaya dönülmedi'));
  const afterDelete = await api(fl.p, 'POST', '/auth/login', { email: 'mert@ornek.com', password: 'yeni-kuzey-isigi-2026' });
  if (afterDelete.status === 200) add('akis-hesap-sil', 'logic', 'silinen hesapla giriş yapılabiliyor');

  // ═══ MÜHÜRLER AÇIK (saat +3 sa) ═══
  await advance(3 * HOUR);
  const cron = await fetch(`${BASE}/api/v1/internal/notify-unlock`, { method: 'POST', headers: { Authorization: 'Bearer qa-cron-secret-1234567890', 'Content-Type': 'application/json', Origin: BASE }, body: '{}' });
  if (!cron.ok) add('reveal-cron', 'api', `notify-unlock ${cron.status} ${await cron.text()}`);
  const unlockMail = (await outbox()).find((m) => m.to === 'elif@ornek.com' && /unlock|acil/i.test(m.tag));
  if (!unlockMail) add('reveal-cron', 'logic', `sahibe "mektupların açıldı" e-postası gitmedi (etiketler: ${(await outbox()).map((m) => m.tag).join(',')})`);
  for (const [path, name, wait] of [['/', 'landing', 2500], ['/dashboard', 'pano', 1500], [`/t/${slug}`, 'agac', 3500], [`/t/${slug}/inbox`, 'gelen-kutusu', 1200], ['/trees/new', 'yeni-agac-kapali', 1000], ['/premium', 'premium', 1000], ['/wallet', 'cuzdan', 1000]]) {
    await go(own.p, path, `reveal-sahip-masaustu-${name}`, { wait });
  }
  // Mektubu ve hediyeyi aç
  own.p.__label = 'reveal-mektup-ac';
  await own.p.goto(`${BASE}/t/${slug}/inbox`); await own.p.waitForSelector('#boot', { state: 'detached' });
  await own.p.locator('.letter-row__main').filter({ hasText: 'Mektup' }).first().click();
  await own.p.waitForTimeout(2200);
  await own.p.screenshot({ path: `${OUT}/reveal-mektup-acik.png` });
  if (!(await own.p.getByText('ışıkla dolsun').count())) add('reveal-mektup-ac', 'logic', 'açılan mektubun içeriği görünmüyor');
  await own.p.keyboard.press('Escape');
  await own.p.locator('.letter-row__main').filter({ hasText: 'Hediye' }).first().click();
  await own.p.waitForTimeout(2200);
  await own.p.screenshot({ path: `${OUT}/reveal-hediye-acik.png` });
  await own.p.keyboard.press('Escape');
  for (const [path, name, wait] of [['/', 'landing', 2500], [`/t/${slug}`, 'agac', 3500], ['/discover', 'kesfet', 1000]]) {
    await go(out.p, path, `reveal-cikis-masaustu-${name}`, { wait });
    await go(outM.p, path, `reveal-cikis-mobil-${name}`, { wait });
  }
  await go(vis.p, `/t/${slug}`, 'reveal-ziyaretci-mobil-agac', { wait: 3500 });
  await go(vis.p, '/sent', 'reveal-ziyaretci-mobil-gonderdiklerim', { wait: 1000 });

  // ═══ SEZON KAPALI (saat +12 gün) ═══
  await advance(12 * DAY);
  for (const [path, name] of [['/', 'landing'], ['/discover', 'kesfet'], [`/t/${slug}`, 'agac'], ['/legal/retention', 'saklama'], ['/login', 'giris']]) {
    await go(out.p, path, `kapali-cikis-masaustu-${name}`, { wait: 1200 });
  }
  await go(outM.p, '/', 'kapali-cikis-mobil-landing', { wait: 1200 });
  // Kapalı sezonda sahip: girişten ayarlara, veri indirme bağlantısı
  own.p.__label = 'kapali-sahip-giris';
  await own.p.goto(`${BASE}/login`); await own.p.waitForSelector('#boot', { state: 'detached' });
  await own.p.waitForTimeout(800);
  // 12 günlük sıçramada oturum 7 günlük hareketsizlik sınırından düşer; kapalı sezonda yeniden giriş yapılabilmeli
  const relog = await api(own.p, 'POST', '/auth/login', { email: 'elif@ornek.com', password: 'kuzey-isigi-2026' });
  if (relog.status !== 200) add('kapali-sahip-giris', 'logic', `kapalı sezonda giriş olmadı: ${relog.status}`);
  await go(own.p, '/settings', 'kapali-sahip-ayarlar', { wait: 1500, full: true });
  const exp = await own.p.evaluate(async () => (await fetch('/api/v1/users/me/export')).status);
  if (exp !== 200) add('kapali-sahip-ayarlar', 'logic', `kapalı sezonda veri indirme ${exp}`);
  await go(own.p, '/dashboard', 'kapali-sahip-pano', { wait: 1200 });
} catch (e) {
  add('betik', 'crash', String(e?.stack ?? e).slice(0, 1200));
} finally {
  await browser.close();
  server.kill('SIGTERM');
  await writeFile(`${OUT}/bulgular.json`, JSON.stringify({ visited, findings }, null, 2));
  const groups = {};
  for (const f of findings) (groups[f.kind] ??= []).push(`${f.where}: ${f.detail}`);
  console.log(`Ziyaret: ${visited.length} sayfa · Bulgu: ${findings.length}`);
  for (const [k, list] of Object.entries(groups)) { console.log(`\n[${k}] ${list.length}`); for (const x of [...new Set(list)].slice(0, 40)) console.log(`  - ${x}`); }
}
