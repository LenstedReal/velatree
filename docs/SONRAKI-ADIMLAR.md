# Sonraki adımlar (ertelenenler)

Site bunlar olmadan da eksiksiz çalışır. Zamanı gelince bu sırayla yapılabilir.

**Kararlar (29 Kasım 2026):** Oracle'a geçiş ileride yapılacak. Resend ve Render için ücretli plan şimdilik düşünülmüyor (e-posta sınırı aşılırsa kalan "mektupların açıldı" e-postaları 1–7 Ocak sabahları gider; tarayıcı bildirimleri ve mektupların açılması bundan etkilenmez). Destek adresi için e-posta yönlendirmesi gerekmiyor (velaglowtree@gmail.com). Sıradaki işler: Google giriş ekranı doğrulaması ve AdSense başvurusu.

## 1. Oracle Object Storage — isteğe bağlı

**Ne işe yarar:** 3D dosyaları (ağaç modelleri, süsler, dokular, görseller) ayrı bir depoda tutup `assets.lenstedreal.xyz` adresinden sunar. Oracle'ın ücretsiz katmanında 20 GB alan var.

**Şu an neden gerekmiyor:** 3D dosyalar (yaklaşık 13 MB) sitenin kendisiyle birlikte Cloudflare'den ücretsiz ve sınırsız sunuluyor. Cloudflare'in ücretsiz sınırları: sürüm başına 20.000 dosya, dosya başına 25 MiB. 1 Ocak e-posta zamanlayıcısı da Oracle'dan bağımsız çalışıyor.

**Ne zaman kurulmalı:** 3D kütüphane bu sınırlara yaklaşırsa ya da kullanıcıların fotoğraf/ses yükleyebildiği bir özellik eklenirse.

**Kurulum (yaklaşık 15 dakika, kod hazır):**
1. Oracle Cloud → **Storage → Buckets → Create Bucket** → ad `velatree-assets`, Standard, **özel** (public değil).
2. Kova → **Pre-Authenticated Requests → Create**: *Bucket* · *Permit object reads* · **Enable Object Listing kapalı** · bitiş tarihi uzak (ör. 2030). Çıkan adres `…/p/<belirteç>/n/<ad-alanı>/b/velatree-assets/o/` biçimindedir → bu **ORACLE_PAR_PREFIX** (sonu `/o/`).
3. Profil → **Customer Secret Keys → Generate Secret Key** → Access Key + Secret (Secret yalnızca bir kez görünür).
4. Termux'ta depo klasöründe (her biri değeri gizli olarak sorar):
   ```bash
   gh secret set OCI_NAMESPACE
   gh secret set OCI_REGION          # ör. eu-frankfurt-1
   gh secret set OCI_BUCKET          # velatree-assets
   gh secret set OCI_ACCESS_KEY_ID
   gh secret set OCI_SECRET_ACCESS_KEY
   gh secret set ORACLE_PAR_PREFIX   # 2. adımdaki adres, sonu /o/
   gh workflow run deploy.yml
   ```
   Deploy dosyaları Oracle'a yükler (sonraki çalıştırmalarda yalnızca değişenleri) ve `assets.lenstedreal.xyz` alan adını kendiliğinden bağlar.
5. Kontrol: `https://assets.lenstedreal.xyz/models/trees/tree_nordic_fir.glb` inmeli.
6. Siteyi Oracle'a geçir:
   ```bash
   gh variable set PUBLIC_ASSETS_BASE_URL --body https://assets.lenstedreal.xyz
   gh workflow run deploy.yml
   ```
   Render'da `ASSETS_BASE_URL` zaten `https://assets.lenstedreal.xyz`. Geri dönmek için değişkeni silip Deploy'u yeniden çalıştırmak yeterli.

## 2. Google AdSense — Google onayından sonra

**Nasıl görünür:** Sayfanın en altında tek bir reklam alanı. Yalnızca çerez iznini "Kabul et" diyenlere ve Premium Deluxe olmayanlara gösterilir. Çocuklara yönelik içerik nedeniyle kişiselleştirilmiş reklam yerine Google'ın onay mesajı (CMP) kullanılır.

**Adımlar:**
0. Ana alan adı yanıt vermeli: Cloudflare → `lenstedreal.xyz` → **DNS** → `@` için A kaydı `192.0.2.1`, **Proxied** (turuncu bulut; eski projeden kalan bir `@` kaydı varsa onu bununla değiştir) → **Rules → Redirect Rules** → koşul: Hostname equals `lenstedreal.xyz` → Dynamic, ifade `concat("https://velatree.lenstedreal.xyz", http.request.uri.path)`, 301, sorgu dizesini koru. Böylece `lenstedreal.xyz/ads.txt` de sitedeki dosyaya gider.
1. adsense.google.com → Google hesabıyla kayıt → **Sites → Add site** → `lenstedreal.xyz` (AdSense ana alan adını onaylar; `velatree` alt alan adı onunla birlikte reklam gösterebilir).
2. Doğrulama: yayıncı kimliği (`ca-pub-…`) kayıttan hemen sonra görünür. Termux'ta `gh variable set PUBLIC_ADSENSE_CLIENT --body ca-pub-XXXXXXXXXXXXXXXX` ve `gh workflow run deploy.yml` → derleme `ads.txt`'yi üretir; 0. adımdaki yönlendirmeyle `https://lenstedreal.xyz/ads.txt` de açılır. AdSense'te doğrulama yöntemi olarak **Ads.txt snippet**'i seç → **Request review**. Google'ın doğrulanmış tarayıcıları (Cloudflare'in onayladığı arama ve reklam botları) giriş kontrolüne takılmadan sayfaları görebilir.
3. Onay gelince (birkaç gün – birkaç hafta) Termux'ta:
   ```bash
   gh variable set PUBLIC_ADSENSE_CLIENT --body ca-pub-XXXXXXXXXXXXXXXX
   gh variable set PUBLIC_ADSENSE_SLOT_FOOTER --body XXXXXXXXXX
   gh workflow run deploy.yml
   ```
   Reklam birimi kimliği: AdSense → **Ads → By ad unit → Display ads** → oluştur → `data-ad-slot` değeri.
4. AdSense → **Privacy & messaging → European regulations** → Google onay mesajını etkinleştir (AB/BK ziyaretçileri için zorunlu).
5. Kontrol: çerezleri kabul edip sayfanın en altına in; reklam alanı görünmeli (yeni hesaplarda reklamların dolması birkaç gün sürebilir).

## 3. Google giriş ekranı marka doğrulaması
Giriş ekranında uygulamanın adı ve logosunun doğrulanmış görünmesi için. Yalnızca ad ve e-posta istendiği için kapsam incelemesi gerekmez.
1. search.google.com/search-console → Google Cloud projesinin sahibi olan hesapla → **Mülk ekle → Alan adı** → `lenstedreal.xyz` → verilen TXT kaydını Cloudflare **DNS**'e ekle (Ad: `@`) → **Doğrula**.
2. console.cloud.google.com → **Google Auth Platform → Branding**: uygulama adı `Vela Glow Tree`; ana sayfa `https://velatree.lenstedreal.xyz`; gizlilik `https://velatree.lenstedreal.xyz/legal/privacy`; koşullar `https://velatree.lenstedreal.xyz/legal/terms`; yetkili alan adı `lenstedreal.xyz`; logo isteğe bağlı (kare PNG, en fazla 1 MB; eklenirse Google onu da inceler) → Save.
3. **Audience** → yayın durumu **In production** olmalı (Testing'de yalnızca test kullanıcıları girebilir).
4. **Verification Center → Verify branding** → gönder. Google birkaç iş günü içinde iletişim e-postasına yazar.

## Diğer küçük işler
- **Yönetici hesabı:** MongoDB Atlas → **Data Explorer** → `velatree` → `users` → kendi belgen → `role: "admin"` → Update. Menüde "Yönetim" görünür (şikâyet edilen mesajlar).
- **Şifreleme anahtarı yedeği:** Render → Environment → `MESSAGE_ENCRYPTION_KEY` değerinin bir kopyası parola yöneticisinde olmalı. Bu anahtar olmadan mühürlü mektuplar açılamaz.
