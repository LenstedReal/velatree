// Kök çatı site (lenstedreal.xyz) derlemesi → dist/hub
// Yalnızca statik HTML + tek CSS: betik yok, çerez yok, dış kaynak yok. Uygulama velatree.lenstedreal.xyz'de çalışır;
// buradaki yasal sayfalar asıl adrestir (uygulamadaki kopyalar buraya kanonik verir). Metinlerin tek kaynağı
// client/src/legal/*.md; Markdown çevirisi scripts/static-pages.mjs ile uygulamadakiyle aynı kurallarla yapılır.
// Kullanım: node scripts/build-hub.mjs  (isteğe bağlı: PUBLIC_SITE_URL, PUBLIC_APP_URL, PUBLIC_ADSENSE_CLIENT …)
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGAL_DOCS, legalVars, markdownToHtml } from './static-pages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const out = path.resolve(root, env.HUB_OUT_DIR || 'dist/hub');
const trim = (u) => u.replace(/\/$/, '');
const pub = {
  APP_NAME: env.PUBLIC_APP_NAME || 'Vela Glow Tree',
  APP_URL: trim(env.PUBLIC_APP_URL || 'https://velatree.lenstedreal.xyz'),
  SITE_URL: trim(env.PUBLIC_SITE_URL || 'https://lenstedreal.xyz'),
  SUPPORT_EMAIL: env.PUBLIC_SUPPORT_EMAIL || 'velaglowtree@gmail.com',
  ADSENSE_CLIENT: env.PUBLIC_ADSENSE_CLIENT || '',
  LEGAL_NAME: env.PUBLIC_LEGAL_NAME || '',
  LEGAL_ADDRESS: env.PUBLIC_LEGAL_ADDRESS || '',
  LEGAL_EMAIL: env.PUBLIC_LEGAL_EMAIL || '',
  KVKK_EMAIL: env.PUBLIC_KVKK_EMAIL || '',
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const owner = esc(pub.LEGAL_NAME || 'LenstedReal');
const year = new Date().getUTCFullYear();

function page({ path: p, title, description, body, noindex = false }) {
  const url = `${pub.SITE_URL}${p}`;
  return `<!doctype html>
<html lang="tr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
${noindex ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${esc(url)}" />`}
<meta name="theme-color" content="#04050a" />
<meta name="color-scheme" content="dark" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="${esc(url)}" />
<meta property="og:image" content="${esc(pub.SITE_URL)}/og.png" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="stylesheet" href="/hub.css" />
</head>
<body>
<header class="top"><a class="brand" href="/">${esc(pub.APP_NAME)}</a><nav aria-label="Ana menü"><a href="/#nasil">Nasıl çalışır?</a><a href="/#sss">SSS</a><a href="/legal/privacy">Gizlilik</a><a class="btn" href="${esc(pub.APP_URL)}/">Siteyi aç</a></nav></header>
${body}
<footer class="foot">
<nav aria-label="Yasal belgeler">${LEGAL_DOCS.map(([k, t]) => `<a href="/legal/${k}">${esc(t)}</a>`).join('')}</nav>
<p>${esc(pub.APP_NAME)} · ${owner} · <a href="mailto:${esc(pub.SUPPORT_EMAIL)}">${esc(pub.SUPPORT_EMAIL)}</a></p>
<p>© ${year} ${owner}</p>
</footer>
</body>
</html>
`;
}

const app = esc(pub.APP_URL);
const n = esc(pub.APP_NAME);
const home = page({
  path: '/',
  title: `${pub.APP_NAME}: 3D yılbaşı ağacı ve yılbaşında açılan mektuplar`,
  description: `${pub.APP_NAME}: tarayıcıda 3D yılbaşı ağacını kur, bağlantını paylaş. Sevdiklerin süs asar, mühürlü mektup ve hediye bırakır; hepsi 1 Ocak 00:00'da aynı anda açılır.`,
  body: `<main>
<section class="hero">
<p class="eyebrow">Sezonluk web uygulaması · 24 Kasım – 31 Ocak</p>
<h1>Ağacını kur, mektuplar yılbaşında açılsın</h1>
<p class="lead">${n}, tarayıcıda çalışan bir 3D yılbaşı ağacı uygulamasıdır. Ağacını kurup süslersin, bağlantısını paylaşırsın; sevdiklerin ağacına süs asar, mühürlü mektup ve sanal hediye kutusu bırakır. Mektuplar 1 Ocak 00:00'a (Türkiye saati) kadar kimseye gösterilmez, yılbaşı gecesi hepsi aynı anda açılır.</p>
<p><a class="btn btn--big" href="${app}/">Siteyi aç</a></p>
</section>

<section id="nasil">
<h2>Nasıl çalışır?</h2>
<ol class="steps">
<li><strong>Hesap aç.</strong> E-posta adresinle ya da Google hesabınla ücretsiz kaydol.</li>
<li><strong>Ağacını kur.</strong> Ağaç modelini, sahneyi ve tepe süsünü seç; 3D düzenleyicide dallara süs as, ışıkları ve simleri seç.</li>
<li><strong>Bağlantını paylaş.</strong> Ağacının bağlantısını arkadaşlarına ve ailene gönder.</li>
<li><strong>Mektuplar birikir.</strong> Ziyaretçiler ağacında bir yer seçip not, mektup ya da hediye kutusu bırakır ve mühürler.</li>
<li><strong>Yılbaşında açılır.</strong> 1 Ocak 00:00'da mühürler aynı anda açılır; gelen kutunda mektuplarını okursun.</li>
</ol>
</section>

<section>
<h2>Neler var?</h2>
<ul class="cards">
<li><h3>Gerçek 3D</h3><p>Tarayıcıda çalışan, ışıklandırması ve kar efektleriyle 3D ağaç ve sahneler. Eski cihazlarda kalite kendiliğinden ayarlanır.</p></li>
<li><h3>Mühürlü mektuplar</h3><p>Mektup ve hediye kartlarının içeriği şifrelenmiş olarak saklanır ve açılış anına kadar ağacın sahibine bile gösterilmez.</p></li>
<li><h3>Arkadaşlar</h3><p>Kullanıcı adınla profil sayfası, arkadaşlık istekleri ve yalnızca arkadaşlarına açık ağaçlar.</p></li>
<li><h3>Pırıl</h3><p>Ağacına gelen mektuplarla büyüyen kar baykuşu; her aşamada yeni bir aksesuar kazanır.</p></li>
<li><h3>Keşfet</h3><p>Herkese açık ağaçları gez, en sevilen ağaçların listesine bak, ağacının hikâye görselini paylaş.</p></li>
<li><h3>Kar taneleri</h3><p>Günlük ödül, ilk ağaç, mesajlar ve Pırıl ödülleriyle kazanılan sezon parası; satılmaz, kar tanesi koleksiyonunu açar.</p></li>
</ul>
</section>

<section id="sss">
<h2>Sık sorulan sorular</h2>
<details><summary>Ücretli mi?</summary><p>Hesap açmak, ağaç kurmak ve mektup bırakmak ücretsizdir. Ücretsiz planda ağaç sayısı sınırlıdır. Ücretli özellikler için ödemeler şu an kapalıdır.</p></details>
<details><summary>Mektuplar ne zaman açılır?</summary><p>Bütün mühürler 1 Ocak 00:00'da (Türkiye saati) aynı anda açılır. O ana kadar içerikler kimseye gösterilmez.</p></details>
<details><summary>Sezon ne zaman?</summary><p>Uygulama her yıl 24 Kasım'da açılır ve 31 Ocak'ta kapanır. Kapalı dönemde ağaç kurulamaz ve mesaj bırakılamaz; hesabına giriş yapmak, verilerini indirmek ve hesabını silmek her zaman mümkündür. Veriler sezon kapanınca silinmez.</p></details>
<details><summary>Kimler kullanabilir?</summary><p>En az 13 yaşında olan herkes. Avrupa Ekonomik Alanı'nda ülkendeki dijital rıza yaşı geçerlidir.</p></details>
<details><summary>Google ile girişte hangi bilgiler alınıyor?</summary><p>Yalnızca hesabını açmak ve tanımak için adın, e-posta adresin ve Google hesap kimliğin (openid, email, profile). Google şifrene, Gmail'ine, Drive'ına ya da başka Google verilerine erişilmez ve bu bilgiler reklam için kullanılmaz. Ayrıntılar <a href="/legal/privacy">Gizlilik Politikası</a>'nda.</p></details>
<details><summary>Reklam var mı?</summary><p>Uygulamanın bazı sayfalarının altında Google AdSense reklamı gösterilebilir; reklam çerezleri yalnızca rızanla yüklenir. Bu sitede reklam ve çerez yoktur. Ayrıntılar <a href="/legal/cookies">Çerez Politikası</a>'nda.</p></details>
<details><summary>Hesabımı ve verilerimi nasıl silerim?</summary><p>Uygulamada "Hesabım" bölümünden verilerini indirebilir ve hesabını silebilirsin; bu, sezon kapalıyken de mümkündür. Ne zaman neyin silindiği <a href="/legal/retention">Veri Saklama ve Silme</a> sayfasında.</p></details>
</section>

<section lang="en">
<h2>About (English)</h2>
<p>${n} is a seasonal web app (24 November – 31 January): you build and decorate a 3D Christmas tree in your browser and share its link. Friends who sign in can hang ornaments and leave sealed letters and virtual gifts on your tree; letters stay sealed until 1 January 00:00 (Istanbul time) and then open all at once. Google Sign-In is optional and is used only to create and identify your account (name, email address and Google account ID; scopes: openid, email, profile). The app runs at <a href="${app}/">${esc(pub.APP_URL.replace(/^https:\/\//, ''))}</a>. Policies: <a href="/legal/privacy">Privacy Policy</a> · <a href="/legal/terms">Terms of Service</a>.</p>
</section>

<section>
<h2>İletişim</h2>
<p>${n}, ${owner} tarafından işletilir. Soru, öneri ve hesap işlemleri için: <a href="mailto:${esc(pub.SUPPORT_EMAIL)}">${esc(pub.SUPPORT_EMAIL)}</a>.</p>
</section>
</main>`,
});

const legalPage = (doc, title, source) =>
  page({
    path: `/legal/${doc}`,
    title: `${title} · ${pub.APP_NAME}`,
    description: `${pub.APP_NAME} ${title}.`,
    body: `<main class="legal"><nav class="toc" aria-label="Yasal belgeler">${LEGAL_DOCS.map(([k, t]) => `<a href="/legal/${k}"${k === doc ? ' aria-current="page"' : ''}>${esc(t)}</a>`).join('')}</nav>
<article class="prose">
${markdownToHtml(source, legalVars({ ...pub, APP_URL: pub.APP_URL }))}
</article></main>`,
  });

const notFound = page({
  path: '/404',
  title: `Sayfa bulunamadı · ${pub.APP_NAME}`,
  description: 'Aradığın sayfa bulunamadı.',
  noindex: true,
  body: `<main class="hero"><h1>Sayfa bulunamadı</h1><p class="lead">Aradığın sayfa burada yok. Ağaçlar ve profiller Vela Glow Tree sitesinde açılır.</p><p><a class="btn" href="/">Ana sayfa</a> <a class="btn" href="${app}/">Siteyi aç</a></p></main>`,
});

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'legal'), { recursive: true });
await writeFile(path.join(out, 'index.html'), home);
await writeFile(path.join(out, '404.html'), notFound);
for (const [doc, title] of LEGAL_DOCS) {
  const source = await readFile(path.join(root, `client/src/legal/${doc}.md`), 'utf8');
  await writeFile(path.join(out, 'legal', `${doc}.html`), legalPage(doc, title, source));
}
await cp(path.join(root, 'hub/hub.css'), path.join(out, 'hub.css'));
await cp(path.join(root, 'client/public/favicon.svg'), path.join(out, 'favicon.svg'));
await cp(path.join(root, 'client/public/og.png'), path.join(out, 'og.png'));
await writeFile(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${pub.SITE_URL}/sitemap.xml\n`);
await writeFile(
  path.join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['/', ...LEGAL_DOCS.map(([k]) => `/legal/${k}`)].map((p) => `<url><loc>${pub.SITE_URL}${p}</loc></url>`).join('\n')}\n</urlset>\n`,
);
// AdSense yayıncı satırı kök alan adında olmalı (alt alan adları da buna bağlanır)
if (pub.ADSENSE_CLIENT) await writeFile(path.join(out, 'ads.txt'), `google.com, ${pub.ADSENSE_CLIENT.replace(/^ca-/, '')}, DIRECT, f08c47fec0942fa0\n`);
// Betik ve dış kaynak yok → en sıkı CSP
await writeFile(
  path.join(out, '_headers'),
  `/*
  Content-Security-Policy: default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
  X-Frame-Options: DENY
  Cache-Control: public, max-age=0, must-revalidate
`,
);
console.log(`✓ Kök site derlendi → ${path.relative(root, out)} (${LEGAL_DOCS.length} yasal sayfa${pub.ADSENSE_CLIENT ? ', ads.txt' : ''})`);
