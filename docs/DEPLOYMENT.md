# Yayına alma rehberi

Önerilen sıra: veritabanı, e-posta ve API, site, varlıklar, ödeme. Site (3. adım) önce de kurulabilir; Render hazır olana kadar açılış ekranında bekler. Hiçbir adımda bir sunucu IP'si girilmez; tüm DNS kayıtlarını Cloudflare kendisi oluşturur. **Anahtarları asla sohbete, koda ya da commit'e yazma** — yalnızca ilgili panele (Render, Cloudflare, GitHub Secrets) gir.

## 0. Depo
1. GitHub'da özel bir depo oluştur, bu klasörü it (`git init && git add . && git commit -m "Vela Glow Tree" && git push`).
2. `client/public/assets` (≈ 13 MB GLB/doku/görsel) depoya dahildir; siteyi varlık sunucusu olmadan da çalıştırır.

## 1. MongoDB Atlas
1. **Create cluster** → M0 (ücretsiz) → bölge: Frankfurt (`eu-central-1`, Render ile aynı yer).
2. **Database Access** → kullanıcı (yalnızca bu veritabanına `readWrite`), güçlü parola.
3. **Network Access** → `0.0.0.0/0` (Render ücretsiz planda sabit çıkış IP'si vermez; erişimi parola + TLS korur).
4. **Connect → Drivers** → **Show Password** açıkken dizeyi kopyala (`mongodb+srv://kullanıcı:parola@velatree.….mongodb.net/`) → Render'da `MONGO_URI`. Veritabanı adı eklemen gerekmez (`MONGO_DB_NAME=velatree`); indeksler ilk açılışta kurulur. Parolayı bilmiyorsan: **Database Access → Edit → Edit Password → Autogenerate → Copy → Update User**.

## 2. Render (API)
1. **New → Blueprint** → depoyu seç → `render.yaml` okunur → servis: `velatree-api` (Frankfurt, Node 22).
2. Panelin sorduğu değerler (boş bırakılanlar sonra **Environment**'tan eklenebilir):
   - `MONGO_URI` (1. adım)
   - `TURNSTILE_SECRET_KEY` (3. adım, 4. madde)
   - `MAIL_API_KEY` (6. adım)
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (6b. adım; boşsa Google düğmesi görünmez)
   - Dodo değerleri (5. adım; şimdilik boş kalabilir, ödeme düğmeleri kapalı görünür)
   `MESSAGE_ENCRYPTION_KEY`, `EDGE_SHARED_SECRET`, `CRON_SECRET` ve `SESSION_SECRET` değerlerini **Render kendisi üretir**. `MESSAGE_ENCRYPTION_KEY`'in bir kopyasını parola yöneticine al (kaybolursa mühürlü mektuplar açılamaz).
3. Cloudflare ile ortak iki gizliyi GitHub'a aktar: Render → servis → **Environment** → değeri kopyala → Termux'ta depo klasöründe `gh secret set EDGE_SHARED_SECRET` (sorunca yapıştır, ekranda görünmez) ve aynısı `CRON_SECRET` için. Ardından **Actions → Deploy → Run workflow**.
4. Adres `https://velatree-api.onrender.com` değilse: `gh variable set RENDER_API_ORIGIN --body https://<adres>.onrender.com` ve Deploy'u yeniden çalıştır.
5. Kontrol: `https://velatree-api.onrender.com/api/v1/health/ready` → `"status":"ready"`, `"db":"up"`, e-posta kuruluysa `"mail":"ok"`. Diğer uçlar doğrudan adresten 403 döner (yalnızca Cloudflare kenarından erişim); bu beklenen durumdur.

## 3. Cloudflare (site + /api kenarı + Turnstile)
Site bir **Cloudflare Worker**'ı olarak yayınlanır (`edge/site/wrangler.toml`): statik dosyalar Worker'ı hiç çalıştırmadan ücretsiz ve sınırsız sunulur, yalnızca `/api/*` kenar kapısından (`functions/api/[[path]].ts`) geçer. Cloudflare Pages yeni hesaplarda "eski yöntem" olduğu için kullanılmaz. Her şey GitHub Actions ile dağıtılır; bilgisayar ya da yerel wrangler gerekmez.
1. **API belirteci:** Cloudflare → profil → **API Tokens → Create Token** → **Edit Cloudflare Workers** şablonu (Workers Scripts + Workers Routes; zone: `lenstedreal.xyz`). Süre: **No expiration**, IP filtresi boş.
2. GitHub gizlileri (Termux'ta depo klasöründe):
   ```bash
   gh secret set CLOUDFLARE_API_TOKEN
   gh secret set CLOUDFLARE_ACCOUNT_ID     # Workers & Pages sayfasında "Account details"
   ```
3. **Actions → Deploy → Run workflow** (ya da bir push). Worker `velatree` adıyla yüklenir ve **`velatree.lenstedreal.xyz` alan adı ile DNS kaydı kendiliğinden bağlanır** — DNS'e elle kayıt ekleme; bu adla eski bir kayıt varsa önce sil. Gizliler eksikken Deploy kırmızı olmaz, uyarı verip atlar.
4. **Turnstile:** Cloudflare → **Turnstile → Add widget** → ad `velatree`, alan adı `velatree.lenstedreal.xyz`, mod **Managed**. Sonra:
   ```bash
   gh variable set PUBLIC_TURNSTILE_SITE_KEY --body "<site anahtarı>"
   gh secret set TURNSTILE_SECRET_KEY        # gizli anahtar
   ```
   Aynı gizli anahtarı Render'a da `TURNSTILE_SECRET_KEY` olarak gir (giriş, kayıt ve şifre sıfırlama sunucuda da doğrulanır). Doğrulama kutusu açılış ekranında ve giriş/kayıt/şifre formlarında görünür; Cloudflare çoğu ziyaretçiyi kendiliğinden doğrular ("Başarılı!"), gerekirse tek dokunuş ister. Geçen ziyaretçiye 12 saatlik imzalı çerez verilir (12 saat içinde açılışta tekrar sorulmaz); çerezsiz API istekleri Render'a hiç ulaşmaz.
5. Render kurulunca `EDGE_SHARED_SECRET` ve `CRON_SECRET`'i GitHub'a aktar (2. adım, 3. madde). Üretimde Render yalnızca kenardan gelen istekleri kabul eder (sağlık yoklaması hariç); böylece Turnstile ve sezon takvimi atlanamaz.
6. Hepsi isteğe bağlı görünür değerler, GitHub **Variables** olarak (`gh variable set AD --body "değer"`): `PUBLIC_LEGAL_NAME` (varsayılan **LenstedReal**), `PUBLIC_LEGAL_EMAIL`, `PUBLIC_KVKK_EMAIL`, `PUBLIC_SUPPORT_EMAIL` (varsayılan velaglowtree@gmail.com). `PUBLIC_LEGAL_ADDRESS` boş bırakılırsa adres sayfalarda hiç görünmez. Sezon tarihlerinin varsayılanı doğrudur (24 Kasım – 31 Ocak, İstanbul saati).
7. Kontrol: `https://velatree.lenstedreal.xyz/api/v1/season` → `"edge":true`. Siteyi aç: açılış ekranı Render'ı uyandırır (Render kurulmadıysa bekler). `https://velatree.lenstedreal.xyz/u/deneme.1234` gibi noktalı yollar da uygulamayı açmalı (tek sayfa uygulaması kipi).

## 3b. Kök çatı site (lenstedreal.xyz)
Ayrı Worker `lenstedreal-hub` (`edge/hub/wrangler.toml`), yalnızca statik dosyalar: `npm run build:hub` → `dist/hub`. Deploy iş akışı onu da yayınlar ve `lenstedreal.xyz` alan adını kendiliğinden bağlar (alan adı başka bir Worker'a bağlıysa önce orada kaldır). Yasal metinlerin asıl adresi burasıdır; uygulamadaki kopyalar kanonik olarak buraya işaret eder (`PUBLIC_SITE_URL`, varsayılan `https://lenstedreal.xyz`). Yönlendirme yok. Ayrıntı: [ADRES-TASIMA.md](ADRES-TASIMA.md).

## 4. Oracle Object Storage + varlık Worker'ı (isteğe bağlı — bkz. [SONRAKI-ADIMLAR.md](SONRAKI-ADIMLAR.md))
1. OCI → **Storage → Buckets → Create** → `velatree-assets`, Standard, **özel** (public değil).
2. Kova → **Pre-Authenticated Requests → Create**: *Bucket* · *Permit object reads* · **Enable Object Listing kapalı** · bitiş tarihi uzak (ör. 2030). Çıkan URL `…/p/<belirteç>/n/<ad-alanı>/b/velatree-assets/o/` biçimindedir → bu **ORACLE_PAR_PREFIX** (sonunda `/o/` olmalı).
3. Profil → **Customer Secret Keys → Generate** → Access Key + Secret (Secret yalnızca bir kez görünür).
4. GitHub gizlileri (her biri değeri gizli olarak sorar):
   ```bash
   gh secret set OCI_NAMESPACE
   gh secret set OCI_REGION          # ör. eu-frankfurt-1
   gh secret set OCI_BUCKET          # velatree-assets
   gh secret set OCI_ACCESS_KEY_ID
   gh secret set OCI_SECRET_ACCESS_KEY
   gh secret set ORACLE_PAR_PREFIX   # 2. adımdaki adres, sonu /o/
   # CRON_SECRET zaten girildi (Render'dakiyle aynı; bkz. 2. adım)
   ```
5. Deploy'u çalıştır. Her çalıştırmada yalnızca değişen varlıklar yüklenir; `velatree-assets` Worker'ı (sezon cron'larıyla) dağıtılır ve gizlileri aktarılır. `assets.lenstedreal.xyz` özel alan adı ve DNS kaydı otomatik oluşur (IP yok).
   (Bilgisayardan elle: `OCI_…=… npm run assets:upload`, ardından `npx wrangler login` → `npx wrangler secret put ORACLE_PAR_PREFIX` / `CRON_SECRET` → `npx wrangler deploy`, hepsi `--config edge/cloudflare/wrangler.toml` ile.)
6. Kontrol: `https://assets.lenstedreal.xyz/models/trees/tree_nordic_fir.glb` indirilmeli.
7. `gh variable set PUBLIC_ASSETS_BASE_URL --body https://assets.lenstedreal.xyz`, Render'da `ASSETS_BASE_URL` aynı → Deploy'u yeniden çalıştır. (CSP bu kökeni otomatik ekler.)

## 5. Dodo Payments
> **30 Kasım 2026:** Dodo hesabı kalıcı olarak reddetti; bu bölüm yalnızca kayıt için duruyor. Yeni sağlayıcıya (Polar) geçiş adımları: [SONRAKI-ADIMLAR.md](SONRAKI-ADIMLAR.md) bölüm 5.

1. Dodo panelinde işletme profilini tamamla (marka: Vela Glow Tree, web sitesi, destek e-postası velaglowtree@gmail.com). Önce **Test Mode**.
2. **Developer → API Keys** → test anahtarı → Render'da `DODO_PAYMENTS_API_KEY`. Sunucu açılışta Premium Deluxe planlarını (aylık $4.99, sezon $19.99) ve tekil ürünleri Dodo'da **kendiliğinden oluşturur** (aynı adlılar varsa yeniden kullanır); `DODO_PRODUCT_MAP` girmek gerekmez. (İstersen elle: `DODO_PAYMENTS_API_KEY=… node scripts/dodo-setup.mjs` eşlemeyi yazdırır; girilirse o kullanılır.)
3. **Developer → Webhooks → Add endpoint** → `https://velatree.lenstedreal.xyz/api/v1/billing/webhooks/dodo` → olaylar: `payment.succeeded`, `refund.succeeded`, `dispute.opened`, `subscription.active`, `subscription.renewed`, `subscription.updated`, `subscription.plan_changed`, `subscription.cancelled`, `subscription.expired`, `subscription.failed`, `subscription.on_hold`, `subscription.paused` (grupların tamamını seçmek de olur; gerekmeyen olaylar yok sayılır) → imzalama anahtarını Render'da `DODO_PAYMENTS_WEBHOOK_KEY` olarak kaydet. API anahtarı izinleri: **Ödeme Oturumları**, **Ürünler** ve **Müşteriler** için *Yazma*, gerisi *Yok*. Test anahtarıyla çalışırken ödeme sayfası yalnızca `BILLING_TEST_EMAILS`'teki hesaplara (virgülle ayrılmış) ve yöneticilere açılır; diğer herkes "Ödemeler çok yakında" görür. Canlıya geçince bu değişkeni sil. Ürün görsellerini sunucu kendisi yükler; ödeme sayfasındaki işletme adı ve logosunu Dodo'nun tasarım ayarlarından `Vela Glow Tree` ve `client/public/icons/icon-512.png` yap.
4. Test kartıyla bir Deluxe ve bir tekil ürün al → Ayarlar'da yetkinin göründüğünü doğrula → müşteri portalından iptal et.
5. Canlıya geçiş: Dodo'da canlı moda geç → aynı izinlerle canlı API anahtarı + aynı adrese canlı webhook → Render'da canlı `DODO_PAYMENTS_API_KEY` ve `DODO_PAYMENTS_WEBHOOK_KEY`, `DODO_PAYMENTS_ENVIRONMENT=live_mode`. `BILLING_TEST_EMAILS` dolu kaldıkça canlıda da yalnızca bu hesaplar ve yöneticiler ödeme yapabilir: önce kendin en ucuz öğeyi gerçek kartla alıp Dodo'dan iade et, çalışınca değişkeni silip herkese aç. Ürünler ve görselleri canlı ortamda kendiliğinden oluşur. Test modunda alınan Premium ve test müşteri kimlikleri canlıda geçersiz sayılır (kayıtlar silinmez; test moduna dönülürse yeniden görünür). Aynı Dodo hesabındaki başka projelerin ürün ve olayları yok sayılır; eski ürünleri Dodo'da arşivlemek yeterli. Dodo hesabı askıdayken canlı ödeme alınamaz; bu durumda yalnızca listedeki hesaplar hata görür, herkes "Ödemeler çok yakında açılıyor" görür.

## 6. E-posta (HTTPS API)
Render'ın ücretsiz planı SMTP portlarını (25/465/587) kapatır; bu yüzden e-postalar sağlayıcının HTTPS API'siyle gider. Varsayılan **Resend**:
1. resend.com → Google/GitHub ile kayıt → **Domains → Add Domain** → `lenstedreal.xyz`, bölge **Ireland (eu-west-1)**.
2. **Sign in to Cloudflare** düğmesi → izin ver: DKIM/SPF kayıtları kendiliğinden eklenir (elle DNS yok). Birkaç dakikada **Verified** olur.
3. **API Keys → Create API Key** → izin *Sending access*, alan adı `lenstedreal.xyz` → çıkan `re_…` anahtarı **bir kez** görünür → Render'da `MAIL_API_KEY`.
4. Kontrol: `/api/v1/health/ready` → `"mail":"ok"`; kayıt ol → doğrulama e-postası gelmeli.

Ücretsiz Resend günde 100 / ayda 3.000 e-posta gönderir. Daha fazlası için ya Resend Pro ya da **Brevo** (ücretsiz günde 300): Brevo'da alan adını doğrula, **SMTP & API → API Keys** ile anahtar al, Render'da `MAIL_TRANSPORT=brevo` ve `MAIL_API_KEY=<xkeysib-…>`. Kota dolarsa 1 Ocak bildirimleri kaybolmaz: gönderilemeyenler cron'un sonraki çalıştırmasında yeniden denenir. (`MAIL_TRANSPORT=smtp` yalnızca ücretli Render planında ya da kendi sunucunda çalışır.)

## 6b. Google ile giriş
1. console.cloud.google.com → üstten **proje seç → New project** → ad `velatree` → Create.
2. Menü → **Google Auth Platform** → **Get started**: uygulama adı `Vela Glow Tree`, destek e-postası; Audience: **External**; iletişim e-postası → Create.
3. **Clients → Create client** → *Web application* → ad `velatree` → **Authorized redirect URIs**: `https://velatree.lenstedreal.xyz/api/v1/auth/google/callback` → Create. Çıkan **Client ID** ve **Client secret**'ı hemen Render'a gir (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`); secret sonradan bir daha gösterilmeyebilir.
4. **Audience → Publish app** (In production). Yalnızca ad ve e-posta istendiği için Google incelemesi gerekmez.
5. Kontrol: giriş sayfasında "Google ile devam et" görünür; Google hesabıyla giriş yapılınca hesap kendiliğinden açılır (e-posta doğrulanmış sayılır). Aynı e-postayla daha önce açılmış hesap varsa ona bağlanır.

## 6c. Tarayıcı bildirimleri
Kurulum gerekmez (Firebase yok): bildirim anahtarı `SESSION_SECRET`'tan türetilir, istenirse `VAPID_PRIVATE_KEY` ile ayrı verilebilir. Kullanıcı **Ayarlar → Bildirimler → Bildirimleri aç** dediğinde izin istenir; ağacına yeni süs/mektup gelince (ağaç başına 10 dakikada en çok bir) ve 1 Ocak 00:00'da "Mektupların açıldı" bildirimi gider. Android/masaüstü tarayıcılarda doğrudan, iPhone/iPad'de site Ana Ekrana eklenince çalışır. Kontrol: Ayarlar → **Deneme bildirimi gönder**.

## 7. İsteğe bağlı
- **AdSense:** adım adım [SONRAKI-ADIMLAR.md](SONRAKI-ADIMLAR.md). Kısaca: onaydan sonra GitHub Variables'ta `PUBLIC_ADSENSE_CLIENT` (ca-pub-…) ve `PUBLIC_ADSENSE_SLOT_FOOTER`; derleme `ads.txt`'yi üretir. AEA/BK için AdSense'te Google onay mesajını etkinleştir. Reklam yalnızca çerez izni verenlere ve Deluxe olmayanlara, sayfanın en altında tek alanda gösterilir.
- **Yönetici hesabı:** Atlas → Data Explorer → `users` → kendi belgen → `role: "admin"`. Ardından menüde "Yönetim" görünür.

## 8. Sezon ve zamanlama
- Takvim kendiliğinden döner: 24 Kasım açılış → 1 Ocak 00:00 mühür → 31 Ocak kapanış. Kapalı dönemde kenar 503 döndürür, Render 15 dk sonra uyur ve yıl boyu uyur.
- Worker cron (UTC): 31 Ara 20:50 ısıtma, 21:00 / 21:10 ve 1–7 Ocak 06:00 "mektupların açıldı" bildirimi/e-postası. Her çalıştırma önce uyuyan sunucuyu uyandırır; iş idempotent olduğundan yalnızca gönderilemeyenler yeniden denenir (ücretsiz Resend'in günlük kotası dolsa da kalanlar sonraki günlerde gider).
- Hazırlık/demo için tek seferlik pencere: Render'da **ve** Cloudflare → Workers → velatree → Settings → Variables'ta `SEASON_OVERRIDE_OPENS_AT/UNLOCK_AT/CLOSES_AT` (üçü birlikte, ISO tarih).

## 9. Yayın öncesi kontrol listesi
- [ ] Politika metinlerinde işletmeci adı (LenstedReal) ve e-posta doğru; metinleri bir hukukçuya okutmak önerilir.
- [ ] `/api/v1/season` kenardan yanıt veriyor; site açılıyor; kayıt + doğrulama e-postası çalışıyor.
- [ ] Bir ağaç kur, başka bir cihazdan ikinci bir hesapla mektup ve hediye bırak; gelen kutusunda içerik görünmüyor.
- [ ] `npm run dev -- --season=reveal` ile açılışı yerelde dene (zarf ve hediye animasyonları).
- [ ] Dodo test satın alması + iptal + webhook günlükleri.
- [ ] `assets.lenstedreal.xyz` üzerinden modeller geliyor (tarayıcı Ağ sekmesi).
- [ ] Atlas yedeği planı (M0'da otomatik yedek yok).

## Maliyet
Render ücretsiz (uyur) · Atlas M0 · Cloudflare Workers ücretsiz kotası (statik dosyalar sınırsız) · Oracle Always Free (20 GB) · Resend ücretsiz (günde 100 e-posta) · Dodo işlem başına komisyon. Yoğun sezon (Aralık) için Render Starter (uyumayan) önerilir; kapalı sezonda tekrar ücretsize dönülebilir.
