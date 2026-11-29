# Yayına alma rehberi

Önerilen sıra: veritabanı ve API, site, varlıklar, ödeme. Site (3. adım) önce de kurulabilir; Render hazır olana kadar yükleme ekranında bekler. Hiçbir adımda bir sunucu IP'si girilmez; tüm DNS kayıtlarını Cloudflare kendisi oluşturur. **Anahtarları asla sohbete, koda ya da commit'e yazma** — yalnızca ilgili panele (Render, Cloudflare, GitHub Secrets) gir.

## 0. Depo
1. GitHub'da özel bir depo oluştur, bu klasörü it (`git init && git add . && git commit -m "Vela Glow Tree" && git push`).
2. `client/public/assets` (≈ 13 MB GLB/doku/görsel) depoya dahildir; siteyi varlık sunucusu olmadan da çalıştırır.

## 1. MongoDB Atlas
1. **Create cluster** → M0 (ücretsiz) → bölge: Frankfurt (`eu-central-1`, Render ile aynı yer).
2. **Database Access** → kullanıcı (yalnızca bu veritabanına `readWrite`), güçlü parola.
3. **Network Access** → `0.0.0.0/0` (Render ücretsiz planda sabit çıkış IP'si vermez; erişimi parola + TLS korur).
4. **Connect → Drivers** → bağlantı dizesini kopyala → Render'da `MONGO_URI` olacak. İndeksler ilk açılışta kurulur.

## 2. Render (API)
1. **New → Blueprint** → depoyu seç → `render.yaml` okunur → servis: `velatree-api` (Frankfurt, Node 22).
2. "sync: false" olan değerleri gir:
   - `MONGO_URI`
   - `MESSAGE_ENCRYPTION_KEY` → kendi terminalinde: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
   - `EDGE_SHARED_SECRET` ve `CRON_SECRET` → `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` (ikisi farklı olsun). Aynı değerleri GitHub'a da gir: `gh secret set EDGE_SHARED_SECRET` ve `gh secret set CRON_SECRET` (3. ve 4. adımlar bunları Cloudflare'e aktarır).
   - `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` (bkz. 6. adım)
   - Dodo değerleri (bkz. 5. adım; şimdilik boş kalabilir, ödeme düğmeleri kapalı görünür)
3. Deploy bitince adresi not et: `https://velatree-api.onrender.com` (alan adı bağlamaya gerek yok; API'ye yalnızca Pages üzerinden gidilir).
4. Kontrol: `https://velatree-api.onrender.com/api/v1/health/ready` → `{"status":"ok"}`. (Doğrudan erişimde `X-Edge-Auth` olmadığı için diğer uçlar istemci IP'sini doğrulayamaz; bu beklenen durumdur.)

## 3. Cloudflare Pages (site + /api kenarı)
Site GitHub Actions ile yayınlanır (`.github/workflows/deploy.yml`). Bilgisayar ya da yerel wrangler gerekmez; adımların hepsi telefondan yapılabilir.
1. **API belirteci:** Cloudflare → profil → **My Profile → API Tokens → Create Token** → **Edit Cloudflare Workers** şablonu → **+ Add more**: `Account` · `Cloudflare Pages` · `Edit` → Account Resources: kendi hesabın · Zone Resources: `Specific zone` · `lenstedreal.xyz` → **Continue to summary → Create Token**. Belirteç bir kez görünür; yalnızca GitHub'a gir.
2. **Account ID:** `lenstedreal.xyz` → **Overview** → sağdaki **API** bölümü.
3. GitHub gizlileri (Termux'ta depo klasöründe; ya da Settings → Secrets and variables → Actions):
   ```bash
   gh secret set CLOUDFLARE_API_TOKEN
   gh secret set CLOUDFLARE_ACCOUNT_ID
   ```
4. **Actions → Deploy → Run workflow** (ya da herhangi bir push). İlk çalıştırma `velatree` Pages projesini kendisi oluşturur; siteyi ve `functions/api/[[path]].ts` kenar fonksiyonunu yükler. Gizliler eksikken Deploy kırmızı olmaz, uyarı verip Cloudflare adımlarını atlar.
5. **Workers & Pages → velatree → Custom domains → Set up a custom domain** → `velatree.lenstedreal.xyz` → **Activate domain**. CNAME kaydını Cloudflare kendisi ekler ve SSL'i verir. **IP girilmez, DNS'e elle kayıt ekleme**; bu adla eski bir kayıt varsa önce onu sil.
6. Render kurulunca: `gh secret set EDGE_SHARED_SECRET` (Render'dakiyle **aynı**). Render adresi `https://velatree-api.onrender.com` değilse `gh variable set RENDER_API_ORIGIN --body https://<adres>.onrender.com`. Deploy'u yeniden çalıştır; iş akışı ikisini kenar fonksiyonuna aktarır.
7. Görünür değerler GitHub **Variables** olarak (`gh variable set AD --body "değer"`): `PUBLIC_LEGAL_NAME`, `PUBLIC_LEGAL_ADDRESS`, `PUBLIC_LEGAL_EMAIL`, `PUBLIC_KVKK_EMAIL`, `PUBLIC_SUPPORT_EMAIL`. Sezon tarihlerinin varsayılanı doğrudur (24 Kasım – 31 Ocak, İstanbul saati).
8. Kontrol: `https://velatree.lenstedreal.xyz/api/v1/season` → kenardan sezon bilgisi (`"edge":true`). Siteyi aç: yükleme ekranı Render'ı uyandırır (Render kurulmadıysa bekler).
9. Sayfa yolları (`/t/…`, `/u/elif.6423` gibi noktalı kullanıcı adları dahil) için `_redirects` **ekleme**: çıktıda kök `404.html` olmadığından Pages kendiliğinden SPA moduna geçer ve bilinmeyen yolları `index.html` ile yanıtlar. (`/* /index.html 200` kuralını Pages "sonsuz döngü" diye reddeder.) Kontrol: `https://velatree.lenstedreal.xyz/u/deneme.1234` uygulamayı açmalı.

> Alternatif: Pages'i **Connect to Git** ile de kurabilirsin (Build command `npm run build`, Output `dist/client`, `NODE_VERSION=22.18.0`; değişkenler Pages → Settings → Variables and Secrets'ta). O durumda `deploy.yml`'deki Pages adımlarını kaldır.

## 4. Oracle Object Storage + varlık Worker'ı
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
   gh secret set CRON_SECRET         # Render'dakiyle aynı
   ```
5. Deploy'u çalıştır. Her çalıştırmada yalnızca değişen varlıklar yüklenir; `velatree-assets` Worker'ı (sezon cron'larıyla) dağıtılır ve gizlileri aktarılır. `assets.lenstedreal.xyz` özel alan adı ve DNS kaydı otomatik oluşur (IP yok).
   (Bilgisayardan elle: `OCI_…=… npm run assets:upload`, ardından `npx wrangler login` → `npx wrangler secret put ORACLE_PAR_PREFIX` / `CRON_SECRET` → `npx wrangler deploy`, hepsi `--config edge/cloudflare/wrangler.toml` ile.)
6. Kontrol: `https://assets.lenstedreal.xyz/models/trees/tree_nordic_fir.glb` indirilmeli.
7. `gh variable set PUBLIC_ASSETS_BASE_URL --body https://assets.lenstedreal.xyz`, Render'da `ASSETS_BASE_URL` aynı → Deploy'u yeniden çalıştır. (CSP bu kökeni otomatik ekler.)

## 5. Dodo Payments
1. Dodo panelinde işletme profilini tamamla (marka: Vela Glow Tree, web sitesi, destek e-postası). Önce **Test Mode**.
2. **Developer → API Keys** → test anahtarı. Kendi terminalinde:
   ```bash
   DODO_PAYMENTS_API_KEY=… DODO_PAYMENTS_ENVIRONMENT=test_mode npm run dodo:setup
   ```
   Betik Premium Deluxe (aylık $4.99, sezon $19.99 — kategori SaaS) ve tekil ürünleri (dijital ürün) oluşturur, aynı adlılar varsa yeniden kullanır ve tek satırlık **DODO_PRODUCT_MAP** yazdırır.
3. Render'a gir: `DODO_PAYMENTS_API_KEY`, `DODO_PRODUCT_MAP`.
4. **Developer → Webhooks → Add endpoint** → `https://velatree.lenstedreal.xyz/api/v1/billing/webhooks/dodo` → betiğin listelediği olayları seç → imzalama anahtarını Render'da `DODO_PAYMENTS_WEBHOOK_KEY` olarak kaydet.
5. Test kartıyla bir Deluxe ve bir tekil ürün al → Ayarlar'da yetkinin göründüğünü doğrula → müşteri portalından iptal et.
6. Canlıya geçiş: canlı anahtarla `DODO_PAYMENTS_ENVIRONMENT=live_mode npm run dodo:setup` → Render'da `DODO_PAYMENTS_ENVIRONMENT=live_mode` + canlı anahtar/harita/webhook anahtarı.

## 6. E-posta (SMTP)
Herhangi bir SMTP sağlayıcısı (Brevo, Resend, Mailgun, Postmark…). `no-reply@lenstedreal.xyz` için sağlayıcının verdiği **SPF, DKIM ve DMARC** kayıtlarını Cloudflare DNS'e ekle (bunlar TXT/CNAME kayıtlarıdır, IP değil). Render'a `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS`. Kontrol: kayıt ol → doğrulama e-postası gelmeli.

## 7. İsteğe bağlı
- **Turnstile** (misafir mesajlarında bot koruması): Cloudflare → Turnstile → site ekle → site anahtarı GitHub Variables'ta `PUBLIC_TURNSTILE_SITE_KEY`, gizli anahtar Render'da `TURNSTILE_SECRET_KEY`.
- **AdSense:** onaydan sonra GitHub Variables'ta `PUBLIC_ADSENSE_CLIENT` (ca-pub-…) ve `PUBLIC_ADSENSE_SLOT_FOOTER`; derleme `ads.txt`'yi üretir. AEA/BK için AdSense'te Google onay mesajını etkinleştir. Reklam yalnızca çerez izni verenlere ve Deluxe olmayanlara, sayfanın en altında tek alanda gösterilir.
- **Yönetici hesabı:** Atlas → Data Explorer → `users` → kendi belgen → `role: "admin"`. Ardından menüde "Yönetim" görünür.

## 8. Sezon ve zamanlama
- Takvim kendiliğinden döner: 24 Kasım açılış → 1 Ocak 00:00 mühür → 31 Ocak kapanış. Kapalı dönemde kenar 503 döndürür, Render 15 dk sonra uyur ve yıl boyu uyur.
- Worker cron (UTC): 31 Ara 20:50 ısıtma, 21:00 / 21:10 / 1 Oca 06:00 "mektupların açıldı" e-postası (iş idempotent, tekrar güvenli).
- Hazırlık/demo için tek seferlik pencere: Render'da **ve** Cloudflare → velatree → Settings → Variables and Secrets'ta `SEASON_OVERRIDE_OPENS_AT/UNLOCK_AT/CLOSES_AT` (üçü birlikte, ISO tarih).

## 9. Yayın öncesi kontrol listesi
- [ ] `PUBLIC_LEGAL_NAME`, `PUBLIC_LEGAL_ADDRESS` dolu; politika metinlerini bir hukukçuya okut.
- [ ] `/api/v1/season` kenardan yanıt veriyor; site açılıyor; kayıt + doğrulama e-postası çalışıyor.
- [ ] Bir ağaç kur, başka bir cihazdan misafir mektubu ve hediye bırak; gelen kutusunda içerik görünmüyor.
- [ ] `npm run dev -- --season=reveal` ile açılışı yerelde dene (zarf ve hediye animasyonları).
- [ ] Dodo test satın alması + iptal + webhook günlükleri.
- [ ] `assets.lenstedreal.xyz` üzerinden modeller geliyor (tarayıcı Ağ sekmesi).
- [ ] Atlas yedeği planı (M0'da otomatik yedek yok).

## Maliyet
Render ücretsiz (uyur) · Atlas M0 · Cloudflare Pages + Worker ücretsiz kotalar · Oracle Always Free (20 GB) · SMTP ücretsiz katman · Dodo işlem başına komisyon. Yoğun sezon (Aralık) için Render Starter (uyumayan) önerilir; kapalı sezonda tekrar ücretsize dönülebilir.
