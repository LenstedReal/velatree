// Ham HTML içerik: JavaScript çalıştırmayan tarayıcılar ve inceleme robotları (Google OAuth marka doğrulaması,
// arama motorları) sayfanın ne olduğunu ve yasal metinleri doğrudan HTML'de görsün diye derlemede üretilir.
// İçerik #root içine konur; React ilk çizimde #root'un içini temizleyip uygulamayı çizer, yükleme ekranı da
// bu sırada önünü kapattığı için ziyaretçinin gördüğü hiçbir şey değişmez.
// Yasal metinler client/src/pages/public.tsx'teki Markdown çiziciyle aynı kurallarla (başlık, liste, kalın, bağlantı)
// ve aynı yer tutucularla çevrilir; tek kaynak client/src/legal/*.md dosyalarıdır.

export const LEGAL_DOCS = [
  ['terms', 'Kullanım Koşulları'],
  ['privacy', 'Gizlilik Politikası'],
  ['kvkk', 'KVKK Aydınlatma Metni'],
  ['cookies', 'Çerez Politikası'],
  ['refunds', 'İade ve İptal Politikası'],
  ['community', 'Topluluk Kuralları'],
  ['retention', 'Veri Saklama ve Silme'],
];

// Kök sitedeki İngilizce tam çeviriler (client/src/legal/en/*.md); anahtarlar ve sıra LEGAL_DOCS ile aynı
export const LEGAL_DOCS_EN = [
  ['terms', 'Terms of Service'],
  ['privacy', 'Privacy Policy'],
  ['kvkk', 'KVKK Privacy Notice'],
  ['cookies', 'Cookie Policy'],
  ['refunds', 'Refund and Cancellation Policy'],
  ['community', 'Community Guidelines'],
  ['retention', 'Data Retention and Deletion'],
];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// public.tsx → fill() ile aynı değerler
export function legalVars(pub) {
  const identity = (email) => [pub.LEGAL_NAME || 'LenstedReal', pub.LEGAL_ADDRESS, email].filter(Boolean).join(' · ');
  const legalEmail = pub.LEGAL_EMAIL || pub.SUPPORT_EMAIL;
  const kvkkEmail = pub.KVKK_EMAIL || pub.SUPPORT_EMAIL;
  return {
    APP_NAME: pub.APP_NAME,
    APP_URL: pub.APP_URL,
    LEGAL_NAME: pub.LEGAL_NAME || 'LenstedReal',
    LEGAL_EMAIL: legalEmail,
    KVKK_EMAIL: kvkkEmail,
    SUPPORT_EMAIL: pub.SUPPORT_EMAIL,
    IDENTITY: identity(legalEmail),
    KVKK_IDENTITY: identity(kvkkEmail),
  };
}

function inline(text) {
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(text))) {
    out += esc(text.slice(last, m.index));
    if (m[1]) out += `<strong>${esc(m[1])}</strong>`;
    else {
      const href = m[3].startsWith('/') || /^(https?:|mailto:)/.test(m[3]) ? m[3] : '#';
      out += `<a href="${esc(href)}"${href.startsWith('/') ? '' : ' rel="noopener noreferrer"'}>${esc(m[2])}</a>`;
    }
    last = re.lastIndex;
  }
  return out + esc(text.slice(last));
}

export function markdownToHtml(source, vars) {
  const filled = source.replace(/\{\{(\w+)\}\}/g, (_m, k) => vars[k] ?? '');
  const blocks = [];
  let list = [];
  const flush = () => {
    if (list.length) blocks.push(`<ul>${list.map((li) => `<li>${inline(li)}</li>`).join('')}</ul>`);
    list = [];
  };
  for (const raw of filled.split('\n')) {
    const line = raw.trimEnd();
    if (line.startsWith('- ')) { list.push(line.slice(2)); continue; }
    flush();
    if (!line.trim()) continue;
    if (line.startsWith('### ')) blocks.push(`<h3>${inline(line.slice(4))}</h3>`);
    else if (line.startsWith('## ')) blocks.push(`<h2>${inline(line.slice(3))}</h2>`);
    else if (line.startsWith('# ')) blocks.push(`<h1>${inline(line.slice(2))}</h1>`);
    else blocks.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return blocks.join('\n');
}

const legalNav = (current) =>
  `<nav aria-label="Yasal belgeler"><ul>${LEGAL_DOCS.map(([k, t]) => `<li><a href="/legal/${k}"${k === current ? ' aria-current="page"' : ''}>${esc(t)}</a></li>`).join('')}</ul></nav>`;

// Ana sayfa: uygulamanın amacı ve Google ile girişin ne için kullanıldığı (Türkçe + kısa İngilizce özet)
export function landingHtml(pub) {
  const n = esc(pub.APP_NAME);
  return `<main class="static-page">
<h1>${n}: 3D yılbaşı ağacını kur, mektuplar yılbaşında açılsın</h1>
<p>${n}, tarayıcıda çalışan bir web uygulamasıdır. Hesabını açıp 3D sanal yılbaşı ağacını kurar, ağacını süsler ve bağlantısını sevdiklerinle paylaşırsın. Ağacını ziyaret eden arkadaşların ağaca süs asar, not, mühürlü mektup ve sanal hediye kutusu bırakır. Mektupların içeriği 1 Ocak 00:00'a kadar kimseye gösterilmez; yılbaşı gecesi hepsi aynı anda açılır.</p>
<h2>Nasıl çalışır?</h2>
<ul>
<li>E-posta adresinle ya da Google hesabınla ücretsiz hesap açarsın.</li>
<li>Ağacının modelini, sahnesini ve tepe süsünü seçip 3D düzenleyicide süslersin.</li>
<li>Ağacının bağlantısını paylaşırsın; ziyaretçiler giriş yapıp ağacına süs ve mektup bırakır.</li>
<li>1 Ocak 00:00'da (Türkiye saati) mühürler açılır ve mektuplarını okursun.</li>
</ul>
<h2>Google ile giriş</h2>
<p>Google ile girişi seçersen yalnızca hesabını açmak ve tanımak için Google'ın bize ilettiği adını, e-posta adresini ve Google hesap kimliğini kullanırız. Google şifrene, Gmail'ine, Drive'ına ya da başka Google verilerine erişmeyiz ve bu bilgileri reklam için kullanmayız. Ayrıntılar <a href="/legal/privacy">Gizlilik Politikası</a>'nda.</p>
<h2 lang="en">About (English)</h2>
<p lang="en">${n} is a seasonal web app: you build and decorate a 3D Christmas tree in your browser and share its link. Friends who sign in can hang ornaments and leave sealed letters and virtual gifts on your tree; letters stay sealed until 1 January 00:00 and then open all at once. Google Sign-In is optional and is used only to create and identify your account (name, email address and Google account ID; scopes: openid, email, profile). See our <a href="/legal/privacy">Privacy Policy</a> and <a href="/legal/terms">Terms of Service</a>.</p>
<p>İletişim: <a href="mailto:${esc(pub.SUPPORT_EMAIL)}">${esc(pub.SUPPORT_EMAIL)}</a></p>
${legalNav('')}
</main>`;
}

export function legalPageHtml(source, pub, doc) {
  return `<main class="static-page">
<article>
${markdownToHtml(source, legalVars(pub))}
</article>
${legalNav(doc)}
<p><a href="/">${esc(pub.APP_NAME)} ana sayfa</a></p>
</main>`;
}

// index.html şablonundan bir yasal sayfa: başlık, kanonik adres ve og:url o sayfaya göre; #root içinde metin.
// canonicalBase: metnin asıl yayımlandığı site (kök çatı site); verilmezse uygulamanın kendi adresi.
export function legalDocument(indexHtml, pub, doc, title, source, canonicalBase = pub.APP_URL) {
  const url = `${canonicalBase}/legal/${doc}`;
  const out = indexHtml
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)} · ${esc(pub.APP_NAME)}</title>`)
    .replace(`<link rel="canonical" href="${pub.APP_URL}" />`, `<link rel="canonical" href="${esc(url)}" />`)
    .replace(`<meta property="og:url" content="${pub.APP_URL}" />`, `<meta property="og:url" content="${esc(url)}" />`)
    .replace('<div id="root"></div>', () => `<div id="root">${legalPageHtml(source, pub, doc)}</div>`);
  if (!out.includes(`href="${esc(url)}"`) || !out.includes('class="static-page"')) throw new Error(`yasal sayfa üretilemedi: ${doc}`);
  return out;
}

export function withLanding(indexHtml, pub) {
  const out = indexHtml.replace('<div id="root"></div>', () => `<div id="root">${landingHtml(pub)}</div>`);
  if (out === indexHtml) throw new Error('index.html içinde <div id="root"></div> bulunamadı');
  return out;
}
