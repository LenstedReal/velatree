// Kök çatı site (lenstedreal.xyz) derlemesi → dist/hub
// Yalnızca statik HTML + tek CSS: betik yok, çerez yok, dış kaynak yok. Uygulama velatree.lenstedreal.xyz'de çalışır;
// buradaki yasal sayfalar asıl adrestir (uygulamadaki kopyalar buraya kanonik verir). Metinlerin tek kaynağı
// client/src/legal/*.md; Markdown çevirisi scripts/static-pages.mjs ile uygulamadakiyle aynı kurallarla yapılır.
// Kullanım: node scripts/build-hub.mjs  (isteğe bağlı: PUBLIC_SITE_URL, PUBLIC_APP_URL, PUBLIC_ADSENSE_CLIENT …)
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGAL_DOCS, LEGAL_DOCS_EN, legalVars, markdownToHtml } from './static-pages.mjs';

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
const app = esc(pub.APP_URL);
const n = esc(pub.APP_NAME);
const mail = `<a href="mailto:${esc(pub.SUPPORT_EMAIL)}">${esc(pub.SUPPORT_EMAIL)}</a>`;

// İki dil: Türkçe (kök) ve İngilizce (/en). Yasal metinlerin İngilizcesi client/src/legal/en/*.md (tam çeviri).
const LANG = {
  tr: {
    base: '', home: '/', legal: '/legal/', docs: LEGAL_DOCS,
    nav: ['Nasıl çalışır?', 'SSS', 'Gizlilik', 'Siteyi aç'], navLabel: 'Ana menü', legalLabel: 'Yasal belgeler', other: ['en', 'English'],
  },
  en: {
    base: '/en', home: '/en/', legal: '/en/legal/', docs: LEGAL_DOCS_EN,
    nav: ['How it works', 'FAQ', 'Privacy', 'Open the site'], navLabel: 'Main menu', legalLabel: 'Legal documents', other: ['tr', 'Türkçe'],
  },
};
const pathFor = (lang, key) => (key === 'home' ? LANG[lang].home : `${LANG[lang].legal}${key}`);

function page({ lang, key, title, description, body, noindex = false }) {
  const L = LANG[lang];
  const [otherLang, otherName] = L.other;
  const url = `${pub.SITE_URL}${pathFor(lang, key)}`;
  const alt = key === '404' ? '' : `<link rel="alternate" hreflang="tr" href="${esc(pub.SITE_URL + pathFor('tr', key))}" />
<link rel="alternate" hreflang="en" href="${esc(pub.SITE_URL + pathFor('en', key))}" />
<link rel="alternate" hreflang="x-default" href="${esc(pub.SITE_URL + pathFor('tr', key))}" />`;
  const switchHref = key === '404' ? LANG[otherLang].home : pathFor(otherLang, key);
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
${noindex ? '<meta name="robots" content="noindex" />' : `<link rel="canonical" href="${esc(url)}" />\n${alt}`}
<meta name="theme-color" content="#04050a" />
<meta name="color-scheme" content="dark" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:type" content="website" />
<meta property="og:url" content="${esc(url)}" />
<meta property="og:image" content="${esc(pub.SITE_URL)}/og.png" />
<meta property="og:locale" content="${lang === 'tr' ? 'tr_TR' : 'en_US'}" />
<link rel="icon" type="image/svg+xml" href="/favicon.svg" />
<link rel="stylesheet" href="/hub.css" />
</head>
<body>
<header class="top"><a class="brand" href="${L.home}">${n}</a><nav aria-label="${L.navLabel}"><a href="${L.home}#how">${L.nav[0]}</a><a href="${L.home}#faq">${L.nav[1]}</a><a href="${L.legal}privacy">${L.nav[2]}</a><a class="lang" href="${switchHref}" hreflang="${otherLang}" lang="${otherLang}">${otherName}</a><a class="btn" href="${app}/">${L.nav[3]}</a></nav></header>
${body}
<footer class="foot">
<nav aria-label="${L.legalLabel}">${L.docs.map(([k, t]) => `<a href="${L.legal}${k}">${esc(t)}</a>`).join('')}</nav>
<p>${n} · ${owner} · ${mail}</p>
<p>© ${year} ${owner} · <a href="${switchHref}" hreflang="${otherLang}" lang="${otherLang}">${otherName}</a></p>
</footer>
</body>
</html>
`;
}

const homeTr = page({
  lang: 'tr',
  key: 'home',
  title: `${pub.APP_NAME}: 3D yılbaşı ağacı ve yılbaşında açılan mektuplar`,
  description: `${pub.APP_NAME}: tarayıcıda 3D yılbaşı ağacını kur, bağlantını paylaş. Sevdiklerin süs asar, mühürlü mektup ve hediye bırakır; hepsi 1 Ocak 00:00'da aynı anda açılır.`,
  body: `<main>
<section class="hero">
<p class="eyebrow">Sezonluk web sitesi · 24 Kasım – 31 Ocak</p>
<h1>Ağacını kur, mektuplar yılbaşında açılsın</h1>
<p class="lead">${n}, tarayıcıda çalışan bir 3D yılbaşı ağacı sitesidir; indirme ya da kurulum gerekmez. Ağacını kurup süslersin, bağlantısını paylaşırsın; sevdiklerin ağacına süs asar, mühürlü mektup ve sanal hediye kutusu bırakır. Mektuplar 1 Ocak 00:00'a (Türkiye saati) kadar kimseye gösterilmez, yılbaşı gecesi hepsi aynı anda açılır.</p>
<p><a class="btn btn--big" href="${app}/">Siteyi aç</a></p>
</section>

<section id="how">
<h2>Nasıl çalışır?</h2>
<ol class="steps">
<li><strong>Hesap aç.</strong> E-posta adresinle ya da Google hesabınla ücretsiz kaydol.</li>
<li><strong>Ağacını kur.</strong> Ağaç modelini, sahneyi ve tepe süsünü seç; 3D düzenleyicide dallara süs as, ışıkları ve simleri seç.</li>
<li><strong>Bağlantını paylaş.</strong> Ağacının bağlantısını arkadaşlarına ve ailene gönder.</li>
<li><strong>Mektuplar birikir.</strong> Ziyaretçiler kendi hesaplarıyla giriş yapar, ağacında bir yer seçip not, mektup ya da hediye kutusu bırakır ve mühürler.</li>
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

<section id="faq">
<h2>Sık sorulan sorular</h2>
<details><summary>Ücretli mi?</summary><p>Hesap açmak, ağaç kurmak ve mektup bırakmak ücretsizdir. Ücretsiz planda ağaç sayısı sınırlıdır. Ücretli özellikler için ödemeler şu an kapalıdır.</p></details>
<details><summary>Mektuplar ne zaman açılır?</summary><p>Bütün mühürler 1 Ocak 00:00'da (Türkiye saati) aynı anda açılır. O ana kadar içerikler kimseye gösterilmez.</p></details>
<details><summary>Sezon ne zaman?</summary><p>Site her yıl 24 Kasım'da açılır ve 31 Ocak'ta kapanır. Kapalı dönemde ağaç kurulamaz ve mesaj bırakılamaz; hesabına giriş yapmak, verilerini indirmek ve hesabını silmek her zaman mümkündür. Veriler sezon kapanınca silinmez.</p></details>
<details><summary>Kimler kullanabilir?</summary><p>En az 13 yaşında olan herkes. Avrupa Ekonomik Alanı'nda ülkendeki dijital rıza yaşı geçerlidir.</p></details>
<details><summary>Google ile girişte hangi bilgiler alınıyor?</summary><p>Yalnızca hesabını açmak ve tanımak için adın, e-posta adresin ve Google hesap kimliğin (openid, email, profile). Google şifrene, Gmail'ine, Drive'ına ya da başka Google verilerine erişilmez ve bu bilgiler reklam için kullanılmaz. Ayrıntılar <a href="/legal/privacy">Gizlilik Politikası</a>'nda.</p></details>
<details><summary>Reklam var mı?</summary><p>${n} sitesinin bazı sayfalarının altında Google AdSense reklamı gösterilebilir; reklam çerezleri yalnızca rızanla yüklenir. Bu tanıtım sayfasında reklam ve çerez yoktur. Ayrıntılar <a href="/legal/cookies">Çerez Politikası</a>'nda.</p></details>
<details><summary>Hesabımı ve verilerimi nasıl silerim?</summary><p>Ayarlar → Gizlilik ve veri bölümünden verilerini indirebilir ("Verilerimi indir") ve hesabını silebilirsin ("Hesabımı sil"); bu, sezon kapalıyken de mümkündür. Ne zaman neyin silindiği <a href="/legal/retention">Veri Saklama ve Silme</a> sayfasında.</p></details>
</section>

<section>
<h2>İletişim</h2>
<p>${n}, ${owner} tarafından işletilir. Soru, öneri ve hesap işlemleri için: ${mail}.</p>
</section>
</main>`,
});

const homeEn = page({
  lang: 'en',
  key: 'home',
  title: `${pub.APP_NAME}: a 3D Christmas tree with letters that open on New Year`,
  description: `${pub.APP_NAME}: build a 3D Christmas tree in your browser and share its link. Your loved ones hang ornaments and leave sealed letters and gifts; everything opens at once on 1 January at 00:00.`,
  body: `<main>
<section class="hero">
<p class="eyebrow">Seasonal website · 24 November – 31 January</p>
<h1>Build your tree, and the letters open on New Year</h1>
<p class="lead">${n} is a 3D Christmas tree website that runs in your browser; nothing to download or install. You set up and decorate your tree and share its link; the people you love hang ornaments and leave sealed letters and virtual gift boxes on it. Letters are shown to no one until 1 January at 00:00 (Istanbul time), and on New Year's night they all open at once.</p>
<p><a class="btn btn--big" href="${app}/">Open the site</a></p>
<p class="muted">The site's interface is currently in Turkish.</p>
</section>

<section id="how">
<h2>How it works</h2>
<ol class="steps">
<li><strong>Create an account.</strong> Sign up for free with your email address or your Google account.</li>
<li><strong>Set up your tree.</strong> Choose the tree model, scene and topper; hang ornaments on the branches in the 3D editor and pick lights and tinsel.</li>
<li><strong>Share your link.</strong> Send your tree's link to your friends and family.</li>
<li><strong>Letters arrive.</strong> Visitors sign in with their own accounts, choose a spot on your tree, leave a note, letter or gift box, and seal it.</li>
<li><strong>They open on New Year.</strong> At 00:00 on 1 January all seals open at the same time, and you read your letters in your inbox.</li>
</ol>
</section>

<section>
<h2>Features</h2>
<ul class="cards">
<li><h3>Real 3D</h3><p>3D trees and scenes with lighting and snow effects, running in the browser. Quality adjusts automatically on older devices.</p></li>
<li><h3>Sealed letters</h3><p>The contents of letters and gift cards are stored encrypted and are not shown even to the tree owner until the opening moment.</p></li>
<li><h3>Friends</h3><p>A profile page with your username, friend requests, and trees visible only to your friends.</p></li>
<li><h3>Pırıl</h3><p>A snow owl that grows with the letters your tree receives, gaining a new accessory at each stage.</p></li>
<li><h3>Discover</h3><p>Browse public trees, see the list of the most loved trees, and share your tree's story image.</p></li>
<li><h3>Snowflakes</h3><p>A seasonal currency earned through the daily reward, your first tree, messages and Pırıl rewards; it cannot be bought and unlocks the snowflake collection.</p></li>
</ul>
</section>

<section id="faq">
<h2>Frequently asked questions</h2>
<details><summary>Is it free?</summary><p>Creating an account, setting up a tree and leaving letters are free. The number of trees is limited on the free plan. Payments for paid features are currently disabled.</p></details>
<details><summary>When do the letters open?</summary><p>All seals open at the same time on 1 January at 00:00 (Istanbul time). Until then, contents are shown to no one.</p></details>
<details><summary>When is the season?</summary><p>The site opens every year on 24 November and closes on 31 January. During the closed period you cannot set up trees or leave messages; signing in, downloading your data and deleting your account are always possible. Data is not deleted when the season closes.</p></details>
<details><summary>Who can use it?</summary><p>Anyone aged 13 or over. In the European Economic Area, the age of digital consent in your country applies.</p></details>
<details><summary>What information is received with Sign in with Google?</summary><p>Only your name, email address and Google account ID (openid, email, profile), used to create and identify your account. Your Google password, Gmail, Drive or any other Google data is not accessed, and this information is not used for advertising. Details are in the <a href="/en/legal/privacy">Privacy Policy</a>.</p></details>
<details><summary>Are there ads?</summary><p>Google AdSense ads may be shown at the bottom of some pages of the ${n} site; advertising cookies are loaded only with your consent. This introduction site has no ads and sets no cookies. Details are in the <a href="/en/legal/cookies">Cookie Policy</a>.</p></details>
<details><summary>How do I delete my account and data?</summary><p>In Settings → Privacy and data you can download your data ("Download my data") and delete your account ("Delete my account"); this is possible even when the season is closed. What is deleted and when is described on the <a href="/en/legal/retention">Data Retention and Deletion</a> page.</p></details>
</section>

<section>
<h2>Contact</h2>
<p>${n} is operated by ${owner}. For questions, suggestions and account requests: ${mail}.</p>
</section>
</main>`,
});

const legalPage = (lang, doc, title, source) => {
  const L = LANG[lang];
  return page({
    lang,
    key: doc,
    title: `${title} · ${pub.APP_NAME}`,
    description: `${pub.APP_NAME} ${title}.`,
    body: `<main class="legal"><nav class="toc" aria-label="${L.legalLabel}">${L.docs.map(([k, t]) => `<a href="${L.legal}${k}"${k === doc ? ' aria-current="page"' : ''}>${esc(t)}</a>`).join('')}</nav>
<article class="prose">
${markdownToHtml(source, legalVars(pub))}
</article></main>`,
  });
};

const notFound = page({
  lang: 'tr',
  key: '404',
  title: `Sayfa bulunamadı · Page not found · ${pub.APP_NAME}`,
  description: 'Aradığın sayfa bulunamadı. The page you are looking for was not found.',
  noindex: true,
  body: `<main class="hero"><h1>Sayfa bulunamadı</h1><p class="lead">Aradığın sayfa burada yok. Ağaçlar ve profiller ${n} sitesinde açılır.</p>
<p lang="en" class="lead">The page you are looking for is not here. Trees and profiles open on the ${n} site.</p>
<p><a class="btn" href="/">Ana sayfa</a> <a class="btn" href="/en/" lang="en">Home</a> <a class="btn" href="${app}/">Siteyi aç</a></p></main>`,
});

await rm(out, { recursive: true, force: true });
await mkdir(path.join(out, 'legal'), { recursive: true });
await mkdir(path.join(out, 'en', 'legal'), { recursive: true });
await writeFile(path.join(out, 'index.html'), homeTr);
await writeFile(path.join(out, 'en', 'index.html'), homeEn);
await writeFile(path.join(out, '404.html'), notFound);
for (const [lang, dir, src] of [['tr', 'legal', 'client/src/legal'], ['en', 'en/legal', 'client/src/legal/en']]) {
  for (const [doc, title] of LANG[lang].docs) {
    const source = await readFile(path.join(root, src, `${doc}.md`), 'utf8');
    await writeFile(path.join(out, dir, `${doc}.html`), legalPage(lang, doc, title, source));
  }
}
await cp(path.join(root, 'hub/hub.css'), path.join(out, 'hub.css'));
await cp(path.join(root, 'client/public/favicon.svg'), path.join(out, 'favicon.svg'));
await cp(path.join(root, 'client/public/og.png'), path.join(out, 'og.png'));
await writeFile(path.join(out, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${pub.SITE_URL}/sitemap.xml\n`);
await writeFile(
  path.join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${['home', ...LEGAL_DOCS.map(([k]) => k)].flatMap((k) => ['tr', 'en'].map((l) => pathFor(l, k))).map((p) => `<url><loc>${pub.SITE_URL}${p}</loc></url>`).join('\n')}\n</urlset>\n`,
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
console.log(`✓ Kök site derlendi → ${path.relative(root, out)} (TR+EN, ${LEGAL_DOCS.length * 2} yasal sayfa${pub.ADSENSE_CLIENT ? ', ads.txt' : ''})`);
