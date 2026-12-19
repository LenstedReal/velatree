# Sonraki adımlar ve proje hafızası

Bu dosya çalışma kurallarını, alınan kararları, bekleyen işleri (isteğe bağlılar dahil) ve ödeme geçişinin adımlarını tek yerde tutar. Site bekleyen işler olmadan da çalışır.

## 0. Proje hafızası

**Çalışma kuralları**
- Kullanıcı yalnızca telefondan çalışır (Android, Termux; depo `~/vela-glow-tree`, GitHub `LenstedReal/velatree`). Yamalar `~/storage/downloads`'a iner; Termux komutuyla uygulanır, commit'lenir ve gönderilir.
- Commit'ler yalnızca LenstedReal adına atılır; Claude ya da Co-Authored-By satırı eklenmez.
- Gizli anahtarlar sohbete yazılmaz; Render ve GitHub gizlilerine kullanıcı kendisi girer. `.env.example` yalnızca yer tutucu içerir.
- Bir yama ancak tip denetimi, birim testleri, derleme ve uçtan uca testlerin hepsi geçerse verilir. Hata kabul edilmez.
- Küçük bir istekte yalnızca istenen değişir; ek bir değişiklik olursa ayrıca söylenir.
- Ağaçtaki parlaklık kısılmaz; görünürlük sorunları parlaklığa dokunmadan çözülür.
- Site her yaşa uygun kalır.

**Şu an yayında**
- Uygulama `https://velatree.lenstedreal.xyz` (Cloudflare). `/api` kenarında Turnstile kapısı var; Google'ın doğrulanmış arama ve reklam tarayıcıları muaf.
- Kök `https://lenstedreal.xyz`: ayrı, betiksiz çatı site (tanıtım, SSS, yasal metinlerin asıl adresi, `ads.txt`). Yönlendirme yok ([ADRES-TASIMA.md](ADRES-TASIMA.md)).
- API Render'da (`velatree-api`, ücretsiz plan). Veritabanı MongoDB Atlas, e-posta Resend; Google ile giriş ve tarayıcı bildirimleri açık.
- Kişisel site `lenstedreal.info`'da (NexoraWatch deposu) Vela kartı var.
- 20 Aralık 2026 kararı: kök çatı site + uygulama alt alan adında; hiçbir adres yönlenmez (lenstedreal.info / nexora düzeni).
- Çerez rızası: AEA/BK/İsviçre ziyaretçilerinde yalnızca Google'ın onay penceresi (CMP); diğer ülkelerde sitenin kendi penceresi. Bölge, kenarın (Cloudflare) bildirdiği ülkeden `features.consentRegion` ile gelir. Bu davranış yalnızca GitHub değişkeni `PUBLIC_ADSENSE_CMP=1` iken açıktır; AdSense → Privacy & messaging → European regulations mesajı yayınlanınca `gh variable set PUBLIC_ADSENSE_CMP --body 1` ve Deploy. Değişken yoksa herkes sitenin penceresini görür.
- Ödemeler kapalı (Dodo reddetti; yeni sağlayıcı henüz belli değil: Polar ya da Shopier düşünülüyor). Yasal metinler ve arayüz sağlayıcı adı vermeden "ödemeler şu an kapalı" der; sağlayıcı netleşince adı Koşullar, Gizlilik, KVKK, İade ve Veri Saklama'ya eklenir.

**Kararlar**
- 29 Kasım 2026: Oracle'a geçiş ileride (isteğe bağlı, bölüm 1). Resend ve Render için ücretli plan şimdilik yok. Destek adresi velaglowtree@gmail.com; e-posta yönlendirmesi gerekmiyor.
- 30 Kasım 2026: Dodo Payments hesabı kalıcı olarak reddetti (gerekçe paylaşılmadı, bekleyen ödeme yok). Web için yeni sağlayıcı: aday Polar, yedekler Creem ve Paddle (bölüm 5). Google Play şimdilik yok; yapılırsa uygulama içinde ödeme Google Play ile, abonelik takibi RevenueCat gibi bir hizmetle olur (bölüm 4).

**Bekleyen işler (sırayla)**
1. Ödeme: Polar'a başvuru ve geçiş (bölüm 5).
2. Google giriş ekranı: Audience → **In production** (Publish app) yapıldı mı kontrol et; ardından marka doğrulaması (bölüm 3).
3. AdSense: inceleme sonucu bekleniyor; onaydan sonra reklam birimi ve onay mesajı (bölüm 2).
4. `MESSAGE_ENCRYPTION_KEY` yedeği ve yönetici rolü ("Diğer küçük işler").
5. Bildirim denemesi: bir telefonda Ayarlar → Tarayıcı bildirimleri → aç; başka bir hesaptan o ağaca mesaj bırak; bildirim gelmeli.
6. İsteğe bağlı: Oracle Object Storage (bölüm 1), Google Play (bölüm 4), Render ya da Resend ücretli planı (şimdilik hayır).

**Bilinen sınırlamalar**
- Render'ın ücretsiz planında 15 dakika istek gelmezse sunucu uyur; ilk ziyaretçi yaklaşık bir dakika bekler. Açılış ekranı bekletir; uzarsa uyarı ve "Yeniden dene" düğmesi çıkar. Sunucuyu sürekli istek göndererek uyanık tutmayı Render kötüye kullanım sayıyor; kalıcı çözüm ücretli plan.
- Resend ücretsiz kotası aşılırsa "mektupların açıldı" e-postaları 1–7 Ocak sabahlarına yayılır; tarayıcı bildirimleri ve mektupların açılması etkilenmez.
- Satın alma yalnızca sezonun açık evresinde (24 Kasım – 31 Aralık) yapılabilir.

**Yama geçmişi**
1 Cloudflare GitHub gizlileri · 2 site Worker + Turnstile · 3 Google girişi, Resend API, CI uçtan uca test · 4 mobil kahraman görseli · 5 giriş zorunlu, görünür Turnstile, yasal kimlik, kamera sınırları · 6 tarayıcı bildirimleri, destek e-postası, Dodo ürünleri · 7 kapsamlı test düzeltmeleri, CI, Dodo test modu koruması · 8 canlıya kademeli geçiş, abonelik yenileme durumu, sorumluluk maddesi · 9 Dodo hata nedeni günlükte · 10 Google görünürlüğü, açılış ekranında yasal bağlantılar · 11 ziyaretçi süsleri belirgin · 12 Pırıl aşama etiketleri · 16 (13–15 dahil, tek paket) telefonda süs seçerken yanlış süsün seçilmesi, süs taşıma, mobil düzenleyicide "Bitti" çubuğunun panelin altında kalması, açılış ekranında "Yeniden dene"nin yasal bağlantıların altında kalması; mobil düzenleyici testi; Google Play ve ödeme planı; bu dosya.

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
0. Kök `lenstedreal.xyz` kendi içeriği olan çatı sitedir ([ADRES-TASIMA.md](ADRES-TASIMA.md)); `ads.txt` oradan açılır (`PUBLIC_ADSENSE_CLIENT` tanımlıysa). Çatı sitede reklam ve çerez yok; reklam yalnızca uygulamada.
1. adsense.google.com → Google hesabıyla kayıt → **Sites → Add site** → `lenstedreal.xyz` (AdSense ana alan adını onaylar; `velatree` alt alan adı onunla birlikte reklam gösterebilir).
2. Doğrulama: yayıncı kimliği (`ca-pub-…`) kayıttan hemen sonra görünür. Termux'ta `gh variable set PUBLIC_ADSENSE_CLIENT --body ca-pub-XXXXXXXXXXXXXXXX` ve `gh workflow run deploy.yml` → derleme `ads.txt`'yi hem uygulamada hem kök sitede üretir: `https://lenstedreal.xyz/ads.txt`. AdSense'te doğrulama yöntemi olarak **Ads.txt snippet**'i seç → **Request review**. Google'ın doğrulanmış tarayıcıları (Cloudflare'in onayladığı arama ve reklam botları) giriş kontrolüne takılmadan sayfaları görebilir.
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
2. console.cloud.google.com → **Google Auth Platform → Branding**: uygulama adı `Vela Glow Tree`; ana sayfa `https://lenstedreal.xyz` (kök çatı site); gizlilik `https://lenstedreal.xyz/legal/privacy`; koşullar `https://lenstedreal.xyz/legal/terms`; yetkili alan adı `lenstedreal.xyz`; logo isteğe bağlı (kare PNG, en fazla 1 MB; eklenirse Google onu da inceler) → Save.
3. **Audience** → yayın durumu **In production** olmalı (Testing'de yalnızca test kullanıcıları girebilir).
4. **Verification Center → Verify branding** → gönder. Google birkaç iş günü içinde iletişim e-postasına yazar.

## 4. Google Play'de yayın — ileride
Site olduğu gibi Play Store'da uygulama olarak da yayımlanabilir. Uygulama, siteyi Chrome'un adres çubuğu olmayan tam ekran modunda (Trusted Web Activity, TWA) açan küçük bir Android paketidir: içerik siteden gelir, site güncellenince uygulama da güncellenir. TWA gerçek Chrome olduğu için Google girişi ve bildirimler çalışır; oturum ve site verileri telefondaki Chrome ile ortaktır.

**Bilinmesi gerekenler:**
- **Kapalı test şartı:** 13 Kasım 2023'ten sonra açılan kişisel geliştirici hesaplarında, üretime başvurmadan önce en az 12 test kullanıcısının 14 gün kesintisiz katıldığı bir kapalı test gerekir (kuruluş hesapları muaf). Şart her yeni uygulama için ayrıdır; İstanbul Street Runner'ın geçmiş olması Vela'yı kapsamaz. Derby Arena'nın test kullanıcıları bu teste de eklenebilir. Dahili test bu süreye sayılmaz.
- **Sezon:** 1 Şubat – 23 Kasım arasında site yalnızca geri sayım, hesap ve yasal sayfaları gösterir. Bu dönemde test kullanıcıları ağaç kuramaz; inceleme bu döneme denk gelirse uygulama işlevsiz görünüp reddedilebilir. Kapalı test, üretim başvurusu ve paket güncellemeleri sezon içinde yapılmalı. 24 Kasım'da başlanırsa yayın yaklaşık Aralık ortasını bulur; sezonun ilk gününde mağazada olmak için test ve üretim onayı bir önceki sezonda (31 Ocak'tan önce) bitmeli. Sezon dışında uygulama mağazada kalabilir ya da Play Console'dan yayından kaldırılıp 24 Kasım'da yeniden açılabilir.
- **Ödeme (plan: web'de Polar, Play uygulamasında Google Play):** Play'den yüklenen uygulamada dijital ürün (reklamsız kullanım ve ek özellikler dahil) yalnızca Google Play Faturalandırma ile satılabilir. Uygulamanın içinde Polar kullanılamaz, web'deki ödemeye bağlantı verilemez, "web'den satın al" denemez. Hesap yönetimi sayfasına yönlendirmek serbest ama o sayfa sonunda ödemeye çıkmamalı; bu yüzden Polar'ın abonelik yönetimi bağlantısı Play sürümünde gizlenir. Uygulama dışında (e-posta, site, sosyal medya) web teklifleri, Play'dekinden farklı fiyatla bile duyurulabilir. Başka ödeme yöntemine izin veren programlar yalnızca AB, ABD, İngiltere gibi ülkelerde ve kayıtlı şirketler için var; Türkiye'de yok. Google'ın kesintisi Türkiye'de yıllık ilk 1 milyon dolarda %15, otomatik yenilenen aboneliklerde %15; Play fiyatı bunu karşılayacak şekilde web'den biraz yüksek tutulabilir. Deluxe hesaba bağlıdır: Polar'dan ya da Play'den alan hem sitede hem uygulamada Deluxe olur (sunucudaki hak kayıtlarına Google Play kaynağı eklenir).
  - **İlk sürüm için en sade yol:** Play sürümünde satış hiç olmaz; Premium sayfası, fiyatlar ve satın alma düğmeleri gizlenir. Web'den Deluxe alanların hakları uygulamada da geçerli olur (Play bu "yalnızca kullanım" modeline izin veriyor).
  - **Play'de satış için gerekenler (ayrı yama, kapalı testle birlikte):** Play Console'da ödeme profili (satıcı hesabı; Türkiye destekleniyor) → abonelik ve ürünleri Play Console'da tanımla → istemci: Digital Goods API + Payment Request API (TWA içinde) → sunucu: her satın almayı Google Play Developer API ile doğrula; yenileme, iptal ve iadeler için Gerçek Zamanlı Geliştirici Bildirimleri'ni (Pub/Sub) dinle. Plan: doğrulama ve abonelik takibi için RevenueCat gibi bir hizmet kullanılacak.
- **Reklam:** Google'ın uygulama içi web görünümü kurallarında Trusted Web Activity desteklenen görünümler arasında; AdSense alanı Play sürümünde de kalabilir. Play Console'da "Reklam içeriyor" işaretlenir.
- **Play sürümünü tanımak:** Başlangıç adresi `/?kaynak=play` olur; site bunu ya da `document.referrer`'ın `android-app://xyz.lenstedreal.velatree` ile başlamasını görünce bayrağı `sessionStorage`'a yazar. `localStorage` kullanılmaz: Chrome ile ortak olduğu için web'de de satın alma gizlenirdi.

**Adımlar (telefondan yapılabilir):**
1. Kod (küçük yama): Play sürümünü tanıma ve satın alma alanlarını gizleme; isteğe bağlı olarak Android simgesi kenarlardan kırpılmasın diye `purpose: "maskable"` bir 512 simge.
2. pwabuilder.com → `https://velatree.lenstedreal.xyz` → **Package for stores → Android** → paket kimliği `xyz.lenstedreal.velatree`, ad `Vela Glow Tree`, başlangıç adresi `/?kaynak=play`, bildirimler (notification delegation) açık, yeni imza anahtarı → indir. Zip'te Play'e yüklenecek `.aab`, imza anahtarı ve parolası, `assetlinks.json` bulunur. Anahtarı ve parolasını parola yöneticisinde sakla; her güncellemede gerekir (Play'in imzalama düzeninde bu yükleme anahtarıdır, kaybolursa Google sıfırlayabilir).
3. Play Console → **Create app** (Vela Glow Tree · App · Free). Mağaza girişi: simge 512×512 (`client/public/icons/icon-512.png`), tanıtım görseli 1024×500 ve en az 2 telefon ekran görüntüsü.
4. **App content:** gizlilik `https://lenstedreal.xyz/legal/privacy`; hesap silme bağlantısı `https://lenstedreal.xyz/legal/retention` (sezon dışında da açılır); Veri güvenliği formu Gizlilik Politikası'ndaki listeyle aynı; reklam var; hedef kitle 13 yaş ve üstü (Koşullar'daki sınır; 13 altı seçilirse Aileler politikası devreye girer); içerik derecelendirmesinde kullanıcıların mesaj gönderebildiği ve raporla/engelle/gizle olduğu belirtilir; **App access** için inceleme ekibine bir test hesabı açılır, bilgileri yalnızca o forma yazılır.
5. **Test and release → Closed testing** → `.aab`'yi yükle → test kullanıcıları (e-posta listesi ya da Google Grubu) → katılım bağlantısını paylaş.
6. **App integrity → Play app signing** → *App signing key certificate* SHA-256 parmak izini zip'teki `assetlinks.json`'a (yükleme anahtarının parmak izinin yanına) ekle → dosyayı depoya `client/public/.well-known/assetlinks.json` olarak koy → deploy. Kontrol: `https://velatree.lenstedreal.xyz/.well-known/assetlinks.json` JSON olarak açılmalı; Play'den kurulan uygulamada üstte adres çubuğu görünmemeli.
7. 12 kişi 14 gün kesintisiz katıldıktan sonra **Dashboard → Apply for production** → soruları yanıtla → onaydan sonra sürümü üretime yükselt.

**Yılda bir:** Play, uygulamaların güncel Android sürümünü hedeflemesini istiyor; sezon içinde PWABuilder'dan aynı imza anahtarı ve bir üst sürüm koduyla yeni paket alıp yükle.

## 5. Ödeme sağlayıcısı: Dodo → Polar
**Şu anki durum:** Dodo hesabı kapandı; sitede gerçek satış yok ve kimseden para alınmadı. Ziyaretçiler Premium sayfasında "Ödemeler çok yakında açılıyor" görür. `BILLING_TEST_EMAILS` dolu olduğu için satın almayı yalnızca test listesi ve yöneticiler deneyebilir; Dodo artık hata verir.

**Adımlar:**
1. polar.sh → bireysel kayıt → kuruluş → ödeme hesabı. Polar ödemeyi Stripe Connect Express ile yapar: Türkiye'deki **TL** banka hesabı gerekir (Wise, Payoneer gibi hesaplar genelde kabul edilmez). Polar satıcı (Merchant of Record) olarak vergileri üstlenir.
2. Ürünler (fiyatlar `shared/catalog.ts` ile aynı): Premium Deluxe aylık 4,99 $, Premium Deluxe Sezon 19,99 $ (yıllık), tekil premium süsler 1,49 $ (tek seferlik).
3. Onay gelince Claude'a "Polar onaylandı" de. Ödeme modülünü Polar'a çeviren yama hazırlanır: ödeme oturumu, webhook doğrulaması, abonelik yönetimi portalı; mevcut hak kayıtları korunur. Yasal metinlerdeki Dodo adları değişir (Kullanım Koşulları, Gizlilik, KVKK, İade ve İptal, Veri Saklama) ve DEPLOYMENT.md güncellenir.
4. Anahtarlar: Polar erişim anahtarını ve webhook gizlisini Render → Environment'a **kendin** gir (sohbete yazma); `DODO_*` değişkenlerini sil.
5. Polar'ın deneme ortamında (sandbox) satın alma ve iade dene. Her şey doğruysa `BILLING_TEST_EMAILS`'i sil; satış herkese açılır.
6. Zaman: bu sezon satın almalar 31 Aralık'ta kapanır. Onay Aralık ortasına kadar gelmezse "çok yakında" yazısını kaldırıp Premium'u bu sezon için kapatan küçük bir yama yapılır; geçiş gelecek sezona kalır.
7. Polar da reddederse sırayla Creem (Türkiye'ye yerel banka ödemesi; her ödemede 7 $/€ ya da %1, hangisi yüksekse) ve Paddle denenir.

## Diğer küçük işler
- **Yönetici hesabı:** MongoDB Atlas → **Data Explorer** → `velatree` → `users` → kendi belgen → `role: "admin"` → Update. Menüde "Yönetim" görünür (şikâyet edilen mesajlar).
- **Şifreleme anahtarı yedeği:** Render → Environment → `MESSAGE_ENCRYPTION_KEY` değerinin bir kopyası parola yöneticisinde olmalı. Bu anahtar olmadan mühürlü mektuplar açılamaz.
