# Yayına alma rehberi

Sıra önemlidir: önce veritabanı ve API, sonra site, en son varlıklar ve ödeme. Hiçbir adımda bir sunucu IP'si girilmez; tüm DNS kayıtlarını Cloudflare kendisi oluşturur. **Anahtarları asla sohbete, koda ya da commit'e yazma** — yalnızca ilgili panele (Render, Cloudflare, GitHub Secrets) gir.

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
   - `EDGE_SHARED_SECRET` ve `CRON_SECRET` → `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` (ikisi farklı olsun)
   - `SMTP_HOST`, `SMTP_USER`, `SMTP_PASS` (bkz. 6. adım)
   - Dodo değerleri (bkz. 5. adım; şimdilik boş kalabilir, ödeme düğmeleri kapalı görünür)
3. Deploy bitince adresi not et: `https://velatree-api.onrender.com` (alan adı bağlamaya gerek yok; API'ye yalnızca Pages üzerinden gidilir).
4. Kontrol: `https://velatree-api.onrender.com/api/v1/health/ready` → `{"status":"ok"}`. (Doğrudan erişimde `X-Edge-Auth` olmadığı için diğer uçlar istemci IP'sini doğrulayamaz; bu beklenen durumdur.)

## 3. Cloudflare Pages (site + /api kenarı)
1. **Workers & Pages → Create → Pages → Connect to Git** → depo.
2. Derleme: Framework `None` · Build command `npm run build` · Output `dist/client` · Root `/`.
3. **Settings → Variables and Secrets** (Production):
   - `NODE_VERSION` = `22.18.0`
   - `RENDER_API_ORIGIN` = `https://velatree-api.onrender.com`
   - `EDGE_SHARED_SECRET` (Secret) = Render'dakiyle **aynı**
   - `SEASON_OPEN_MONTH_DAY` = `11-24`, `SEASON_CLOSE_MONTH_DAY` = `01-31`, `SEASON_UTC_OFFSET_MINUTES` = `180`
   - `PUBLIC_APP_URL` = `https://velatree.lenstedreal.xyz`, `PUBLIC_SUPPORT_EMAIL`, `PUBLIC_LEGAL_NAME`, `PUBLIC_LEGAL_ADDRESS`, `PUBLIC_LEGAL_EMAIL`, `PUBLIC_KVKK_EMAIL`
   - `PUBLIC_ASSETS_BASE_URL` = şimdilik `/assets` (4. adımdan sonra `https://assets.lenstedreal.xyz`)
4. **Custom domains → Set up a custom domain** → `velatree.lenstedreal.xyz`. `lenstedreal.xyz` zaten Cloudflare'de olduğu için CNAME kaydını Cloudflare kendisi ekler ve SSL'i verir. **IP girilmez.**
5. Kontrol: `https://velatree.lenstedreal.xyz/api/v1/season` → kenardan sezon bilgisi (`"edge":true`). Siteyi aç: yükleme ekranı Render'ı uyandırır.
6. `functions/api/[[path]].ts` otomatik algılanır; ayrıca bir şey kurmana gerek yok.
7. Sayfa yolları (`/t/…`, `/u/elif.6423` gibi noktalı kullanıcı adları dahil) için `_redirects` **ekleme**: çıktıda kök `404.html` olmadığından Pages kendiliğinden SPA moduna geçer ve bilinmeyen yolları `index.html` ile yanıtlar. (`/* /index.html 200` kuralını Pages "sonsuz döngü" diye reddeder.) Kontrol: `https://velatree.lenstedreal.xyz/u/deneme.1234` uygulamayı açmalı.

> Alternatif: Pages'i Git'e bağlamak yerine `.github/workflows/deploy.yml` ile dağıt (GitHub Secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`; Variables: `PUBLIC_*`).

## 4. Oracle Object Storage + varlık Worker'ı
1. OCI → **Storage → Buckets → Create** → `velatree-assets`, Standard, **özel** (public değil).
2. Kova → **Pre-Authenticated Requests → Create**: *Bucket* · *Permit object reads* · **Enable Object Listing kapalı** · bitiş tarihi uzak (ör. 2030). Çıkan URL `…/p/<belirteç>/n/<ad-alanı>/b/velatree-assets/o/` biçimindedir → bu **ORACLE_PAR_PREFIX** (sonunda `/o/` olmalı).
3. Profil → **Customer Secret Keys → Generate** → Access Key + Secret (Secret yalnızca bir kez görünür).
4. Kendi terminalinde (değerleri komut geçmişine yazmamak için `.env.local` + `set -a; . ./.env.local; set +a` kullanabilirsin):
   ```bash
   OCI_NAMESPACE=… OCI_REGION=eu-frankfurt-1 OCI_BUCKET=velatree-assets \
   OCI_ACCESS_KEY_ID=… OCI_SECRET_ACCESS_KEY=… npm run assets:upload
   ```
   Değişmeyen dosyalar atlanır; sonraki çalıştırmalar yalnızca farkı yükler.
5. Worker:
   ```bash
   npx wrangler login
   npx wrangler secret put ORACLE_PAR_PREFIX --config edge/cloudflare/wrangler.toml
   npx wrangler secret put CRON_SECRET       --config edge/cloudflare/wrangler.toml   # Render'dakiyle aynı
   npx wrangler deploy --config edge/cloudflare/wrangler.toml
   ```
   `assets.lenstedreal.xyz` özel alan adı ve DNS kaydı otomatik oluşur (IP yok). Cron tetikleyicileri de bu Worker'dadır.
6. Kontrol: `https://assets.lenstedreal.xyz/models/trees/tree_nordic_fir.glb` indirilmeli.
7. Pages'te `PUBLIC_ASSETS_BASE_URL=https://assets.lenstedreal.xyz` yap, Render'da `ASSETS_BASE_URL` aynı → Pages'i yeniden dağıt. (CSP bu kökeni otomatik ekler.)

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
- **Turnstile** (misafir mesajlarında bot koruması): Cloudflare → Turnstile → site ekle → site anahtarı Pages'te `PUBLIC_TURNSTILE_SITE_KEY`, gizli anahtar Render'da `TURNSTILE_SECRET_KEY`.
- **AdSense:** onaydan sonra Pages'te `PUBLIC_ADSENSE_CLIENT` (ca-pub-…) ve `PUBLIC_ADSENSE_SLOT_FOOTER`; derleme `ads.txt`'yi üretir. AEA/BK için AdSense'te Google onay mesajını etkinleştir. Reklam yalnızca çerez izni verenlere ve Deluxe olmayanlara, sayfanın en altında tek alanda gösterilir.
- **Yönetici hesabı:** Atlas → Data Explorer → `users` → kendi belgen → `role: "admin"`. Ardından menüde "Yönetim" görünür.

## 8. Sezon ve zamanlama
- Takvim kendiliğinden döner: 24 Kasım açılış → 1 Ocak 00:00 mühür → 31 Ocak kapanış. Kapalı dönemde kenar 503 döndürür, Render 15 dk sonra uyur ve yıl boyu uyur.
- Worker cron (UTC): 31 Ara 20:50 ısıtma, 21:00 / 21:10 / 1 Oca 06:00 "mektupların açıldı" e-postası (iş idempotent, tekrar güvenli).
- Hazırlık/demo için tek seferlik pencere: Render **ve** Pages'te `SEASON_OVERRIDE_OPENS_AT/UNLOCK_AT/CLOSES_AT` (üçü birlikte, ISO tarih).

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
