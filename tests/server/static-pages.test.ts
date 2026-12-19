import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error — düz JS derleme modülü (tür bildirimi yok)
import { LEGAL_DOCS, LEGAL_DOCS_EN, markdownToHtml, legalVars, legalDocument, withLanding, landingHtml } from '../../scripts/static-pages.mjs';

// Ham HTML içerik: inceleme robotları (Google marka doğrulaması) ana sayfanın amacını ve yasal metinleri JavaScript'siz görür.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const pub = { APP_NAME: 'Vela Glow Tree', APP_URL: 'https://lenstedreal.xyz', SUPPORT_EMAIL: 'velaglowtree@gmail.com', LEGAL_NAME: '', LEGAL_ADDRESS: '', LEGAL_EMAIL: '', KVKK_EMAIL: '' };
const template = '<!doctype html><html><head><title>Vela Glow Tree · Ağacını kur</title><meta property="og:url" content="https://lenstedreal.xyz" /><link rel="canonical" href="https://lenstedreal.xyz" /></head><body><div id="boot"></div><div id="root"></div></body></html>';

describe('Ham HTML sayfalar (static-pages)', () => {
  test('yasal belge listesi uygulamadakiyle (public.tsx) aynı: anahtarlar ve başlıklar', async () => {
    const tsx = await readFile(path.join(root, 'client/src/pages/public.tsx'), 'utf8');
    const app = [...tsx.matchAll(/^\s+(\w+): \{ title: '([^']+)', body: \w+ \},$/gm)].map((m) => [m[1], m[2]]);
    assert.deepEqual(LEGAL_DOCS, app);
  });

  test('her yasal metin üretilir: yer tutucu kalmaz, başlık/kanonik adres o sayfaya göre', async () => {
    for (const [doc, title] of LEGAL_DOCS) {
      const md = await readFile(path.join(root, `client/src/legal/${doc}.md`), 'utf8');
      const html = legalDocument(template, pub, doc, title, md);
      assert.match(html, new RegExp(`<title>${title} · Vela Glow Tree</title>`), doc);
      assert.match(html, new RegExp(`<link rel="canonical" href="https://lenstedreal.xyz/legal/${doc}" />`), doc);
      assert.match(html, new RegExp(`<meta property="og:url" content="https://lenstedreal.xyz/legal/${doc}" />`), doc);
      assert.match(html, /<div id="root"><main class="static-page">/, doc);
      assert.doesNotMatch(html, /\{\{\w+\}\}/, doc);
      assert.match(html, new RegExp(`aria-current="page">${title}<`), doc);
    }
  });

  test('gizlilik politikası Google ile girişte işlenen verileri ham HTML\'de açıklar', async () => {
    const md = await readFile(path.join(root, 'client/src/legal/privacy.md'), 'utf8');
    const html = legalDocument(template, pub, 'privacy', 'Gizlilik Politikası', md);
    assert.match(html, /<h1>Gizlilik Politikası<\/h1>/);
    assert.match(html, /<strong>Google ile giriş:<\/strong>/);
    assert.match(html, /<h2>10\. Değişiklikler<\/h2>/, 'metin sonuna kadar eksiksiz olmalı');
  });

  test('Markdown çevirisi güvenli: HTML kaçışı, liste, kalın, bağlantılar', () => {
    const html = markdownToHtml('# Başlık <x>\n\n- **kalın** & [iç](/legal/kvkk)\n- [dış](https://example.com) [kötü](javascript:alert(1))\n\n{{APP_NAME}} "tırnak"', legalVars(pub));
    assert.equal(
      html,
      '<h1>Başlık &lt;x&gt;</h1>\n<ul><li><strong>kalın</strong> &amp; <a href="/legal/kvkk">iç</a></li><li><a href="https://example.com" rel="noopener noreferrer">dış</a> <a href="#" rel="noopener noreferrer">kötü</a>)</li></ul>\n<p>Vela Glow Tree &quot;tırnak&quot;</p>',
    );
  });

  test('ana sayfa: uygulamanın amacı, Google girişinin kapsamı ve yasal bağlantılar #root içinde', () => {
    const html = withLanding(template, pub);
    assert.match(html, /<div id="root"><main class="static-page">\n<h1>Vela Glow Tree: 3D yılbaşı ağacını kur/);
    assert.match(html, /openid, email, profile/);
    for (const [doc] of LEGAL_DOCS) assert.match(html, new RegExp(`href="/legal/${doc}"`));
    assert.match(landingHtml(pub), /mailto:velaglowtree@gmail\.com/);
    assert.throws(() => withLanding('<div id="app"></div>', pub));
  });

  test('uygulamadaki yasal kopya kök siteye kanonik verir', async () => {
    const md = await readFile(path.join(root, 'client/src/legal/terms.md'), 'utf8');
    const app = { ...pub, APP_URL: 'https://velatree.lenstedreal.xyz' };
    const t = template.replaceAll('https://lenstedreal.xyz', 'https://velatree.lenstedreal.xyz');
    const html = legalDocument(t, app, 'terms', 'Kullanım Koşulları', md, 'https://lenstedreal.xyz');
    assert.match(html, /<link rel="canonical" href="https:\/\/lenstedreal\.xyz\/legal\/terms" \/>/);
  });
});

describe('Kök çatı site (build-hub)', () => {
  test('İngilizce yasal metinler tam çeviri: aynı belgeler, aynı başlık ve madde sayısı, Türkçe bağlantı yok', async () => {
    assert.deepEqual(LEGAL_DOCS_EN.map(([k]: [string]) => k), LEGAL_DOCS.map(([k]: [string]) => k));
    const shape = (md: string) => ({ h: (md.match(/^#{1,3} /gm) ?? []).length, li: (md.match(/^- /gm) ?? []).length, ph: (md.match(/\{\{\w+\}\}/g) ?? []).sort() });
    for (const [doc] of LEGAL_DOCS) {
      const tr = await readFile(path.join(root, `client/src/legal/${doc}.md`), 'utf8');
      const en = await readFile(path.join(root, `client/src/legal/en/${doc}.md`), 'utf8');
      assert.deepEqual(shape(en), shape(tr), doc);
      assert.match(en, /Turkish version prevails/, doc);
      assert.doesNotMatch(en, /\]\(\/legal\//, doc);
      assert.doesNotMatch(en.replace(/Pırıl|Türkiye|15\/1-ğ/g, ''), /[ğışĞİŞ]/, `${doc}: çevrilmemiş Türkçe kalmış`);
    }
  });

  test('derlenir: betiksiz sayfalar, kanonik adresler, uygulama bağlantısı, ads.txt, sıkı CSP, kırık iç bağlantı yok', async () => {
    const out = await mkdtemp(path.join(tmpdir(), 'vgt-hub-'));
    try {
      await promisify(execFile)(process.execPath, [path.join(root, 'scripts/build-hub.mjs')], { env: { ...process.env, HUB_OUT_DIR: out, PUBLIC_ADSENSE_CLIENT: 'ca-pub-1234567890123456' } });
      const files = [...(await readdir(out)), ...(await readdir(path.join(out, 'legal'))).map((f) => `legal/${f}`), ...(await readdir(path.join(out, 'en'))).map((f) => `en/${f}`), ...(await readdir(path.join(out, 'en/legal'))).map((f) => `en/legal/${f}`)];
      for (const f of ['index.html', 'en/index.html', '404.html', 'hub.css', 'favicon.svg', 'og.png', 'robots.txt', 'sitemap.xml', 'ads.txt', '_headers', ...LEGAL_DOCS.flatMap(([k]: [string]) => [`legal/${k}.html`, `en/legal/${k}.html`])]) assert.ok(files.includes(f), f);
      const en = await readFile(path.join(out, 'en/legal/privacy.html'), 'utf8');
      assert.match(en, /<html lang="en">/);
      assert.match(en, /<link rel="canonical" href="https:\/\/lenstedreal\.xyz\/en\/legal\/privacy" \/>/);
      assert.match(en, /hreflang="tr" href="https:\/\/lenstedreal\.xyz\/legal\/privacy"/);
      assert.match(en, /<strong>Sign in with Google:<\/strong>/);
      const index = await readFile(path.join(out, 'index.html'), 'utf8');
      assert.match(index, /<link rel="canonical" href="https:\/\/lenstedreal\.xyz\/" \/>/);
      assert.match(index, /href="https:\/\/velatree\.lenstedreal\.xyz\/"/);
      assert.match(index, /openid, email, profile/);
      const privacy = await readFile(path.join(out, 'legal/privacy.html'), 'utf8');
      assert.match(privacy, /<link rel="canonical" href="https:\/\/lenstedreal\.xyz\/legal\/privacy" \/>/);
      assert.match(privacy, /<strong>Google ile giriş:<\/strong>/);
      assert.doesNotMatch(privacy, /Dodo/);
      assert.match(await readFile(path.join(out, '404.html'), 'utf8'), /<meta name="robots" content="noindex" \/>/);
      assert.equal(await readFile(path.join(out, 'ads.txt'), 'utf8'), 'google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n');
      assert.match(await readFile(path.join(out, '_headers'), 'utf8'), /default-src 'none'; style-src 'self'; img-src 'self'/);
      const sitemap = await readFile(path.join(out, 'sitemap.xml'), 'utf8');
      assert.equal((sitemap.match(/<loc>/g) ?? []).length, 2 * (1 + LEGAL_DOCS.length));
      for (const f of files.filter((x) => x.endsWith('.html'))) {
        const html = await readFile(path.join(out, f), 'utf8');
        assert.doesNotMatch(html, /<script|\{\{\w+\}\}|style="/i, f);
        for (const [, href] of html.matchAll(/href="(\/[^"#]*)/g)) {
          const target = href.endsWith('/') ? `${href.slice(1)}index.html` : `${href.slice(1)}${/\.\w+$/.test(href) ? '' : '.html'}`;
          assert.ok(files.includes(target), `${f} → ${href}`);
        }
      }
    } finally {
      await rm(out, { recursive: true, force: true });
    }
  });
});
