# Gizlilik Politikası

Yürürlük tarihi: 29 Kasım 2026 · Son güncelleme: 20 Aralık 2026

{{APP_NAME}} olarak gizliliğini ciddiye alıyoruz. Bu politika hangi verileri neden işlediğimizi, nerede sakladığımızı ve haklarını açıklar. Türkiye'deki kullanıcılar için ayrıntılı bilgi [KVKK Aydınlatma Metni](/legal/kvkk)'nde yer alır.

## 1. Veri sorumlusu
{{IDENTITY}} ({{APP_NAME}} hizmetinin işletmecisi)

## 2. Topladığımız veriler
- **Hesap verileri:** e-posta adresi, görünen ad, herkese açık **kullanıcı adı**, seçtiğin avatar, şifrenin tek yönlü özeti (Argon2id; şifrenin kendisini asla saklamayız), e-posta doğrulama durumu, kayıt ve son giriş tarihleri, kabul ettiğin koşulların sürümü.
- **Ağaç verileri:** ağaç adı, seçilen model, sahne, tepe süsü, gizlilik ayarları, süslerin ve hediyelerin 3D konumları, ziyaret sayısı.
- **Mesajlar ve hediyeler:** bıraktığın veya aldığın notlar, mektuplar ve hediye kartları. İçerikler veritabanında **AES-256-GCM ile şifrelenmiş** olarak saklanır; sezon kilidi açılana kadar kimseye gösterilmez.
- **Google ile giriş:** bu yolu seçersen Google'ın bize ilettiği ad, e-posta adresi ve hesabını eşleştirmek için Google hesap kimliğin. Google şifrene erişmeyiz.
- **Bildirimler:** e-posta bildirim tercihin; tarayıcı bildirimlerini açtığın cihazlar için tarayıcının verdiği bildirim adresi, şifreleme anahtarları ve tarayıcı bilgisi.
- **Sosyal veriler:** arkadaşlık istekleri ve arkadaş listen.
- **Kar tanesi hareketleri:** kazanım ve harcama kayıtları (tür, miktar, tarih). Pırıl'ın aşaması ağaçlarına gelen mesaj sayısından hesaplanır; ayrıca saklanmaz.
- **Cihazında tutulanlar:** çerez tercihin, 3D görüntü kalitesi tercihin, bildirim önerisini kapattığın bilgisi ve doğrulama sonrası dönülecek sayfa tarayıcının yerel deposunda tutulur; sunucuya gönderilmez. "Hikâye görseli" cihazında oluşturulur, bize yüklenmez.
- **Oturum ve güvenlik verileri:** oturum çerezinin özeti, tarayıcı bilgisi, IP adresinin kısaltılmış hali (son bölümü sıfırlanmış), hız sınırlama ve kötüye kullanım önleme için IP adresinden türetilen tek yönlü bir parmak izi.
- **Ödeme verileri:** ödemeler şu an kapalıdır. Açıldığında satın aldığın ürün, abonelik durumu ve ödeme sağlayıcısındaki müşteri kimliğin işlenir; kart bilgilerin ödeme sağlayıcısı tarafından işlenir ve bize ulaşmaz.
- **Raporlar ve engellemeler:** yaptığın bildirimler ve engellediğin gönderenler.

## 3. Verileri neden işliyoruz
- Hizmeti sunmak (hesap, ağaç, mesajlar) — sözleşmenin ifası.
- Güvenlik, kötüye kullanımın ve spam'in önlenmesi — meşru menfaat.
- Ödemeleri ve Premium erişimini yönetmek — sözleşmenin ifası ve yasal yükümlülük.
- Hesapla ilgili zorunlu e-postalar (doğrulama, şifre sıfırlama, güvenlik bildirimi) — sözleşmenin ifası.
- Tarayıcı ve e-posta bildirimleri (ağacına mesaj gelmesi, 1 Ocak'ta mühürlerin açılması) — senin isteğinle; Ayarlar'dan dilediğin an kapatabilirsin.
- Reklam gösterimi (Google AdSense) — yalnızca **açık rızan** ile.

## 4. Kimlerle paylaşıyoruz (hizmet sağlayıcılar)
- **Cloudflare** — alan adı, güvenlik, içerik dağıtımı ve siteye girişte bot doğrulaması (Turnstile).
- **Render** — uygulama sunucusu.
- **MongoDB Atlas** — veritabanı.
- **Oracle Cloud Object Storage** — kullanılıyorsa 3D modeller ve görseller (kişisel veri içermez).
- **Resend** — hesap ve bildirim e-postalarının gönderimi.
- **Ödeme sağlayıcısı** — ödemeler şu an kapalıdır; açıldığında ödeme işlemlerini yetkili satıcı (Merchant of Record) olarak yapan sağlayıcı burada adıyla belirtilir.
- **Google** — Google ile giriş (yalnızca bu yolu seçersen), yazı tipleri (Google Fonts) ve rızanla reklam (AdSense).
- **Tarayıcı bildirim servisleri** (Google, Mozilla, Apple, Microsoft) — tarayıcı bildirimlerinin cihazına iletilmesi; bildirimin içeriği bu servislere şifreli gider.

Bu sağlayıcıların bir kısmı yurt dışındadır; aktarımlar KVKK ve GDPR'daki aktarım kurallarına uygun güvencelerle yapılır. Verilerini satmayız.

## 4a. Herkese görünen bilgiler
Kullanıcı adın, görünen adın ve avatarın profil sayfanda görünür. "Herkese açık" ağaçların Keşfet ve Top 100 listelerinde yer alabilir. "Bağlantıyla", "Arkadaşlar" ve "Özel" ağaçlar listelenmez.

## 5. Mektupların gizliliği
Bir mektubun içeriğini, kilit açılana kadar ağaç sahibi dahil hiç kimse — biz de dahil, olağan işletim sürecinde — görüntüleyemez. Kilit, cihazının saatine değil sunucunun saatine bağlıdır. Kilit açıldıktan sonra içeriği yalnızca ağacın sahibi görür.

## 6. Saklama süreleri
Ayrıntılar [Veri Saklama ve Silme](/legal/retention) sayfasındadır. Özetle: hesap verileri hesabın silinene kadar, oturumlar en fazla 30 gün, doğrulama bağlantıları 48 saat, şifre sıfırlama bağlantıları 30 dakika, ödeme olay kayıtları 90 gün saklanır; tarayıcı bildirim abonelikleri bildirimleri kapatınca, çıkış yapınca ya da cihaza artık ulaşılamayınca silinir.

## 7. Hakların
Verilerine erişme, düzeltme, silme, işlemeye itiraz etme, verilerini taşınabilir biçimde alma ve rızanı geri çekme hakkına sahipsin. Verilerini Ayarlar → **Verilerimi indir** ile JSON olarak alabilir, **Hesabımı sil** ile silebilirsin. Diğer talepler için: {{KVKK_EMAIL}}.

## 8. Çocuklar
Hizmet 13 yaşın altındaki çocuklara yönelik değildir. 13 yaşından küçük bir çocuğun hesap açtığını fark edersek hesabı sileriz.

## 9. Güvenlik
Şifreler Argon2id ile özetlenir; oturum çerezleri HttpOnly, Secure ve SameSite özellikleriyle korunur; mesaj içerikleri şifrelenir; tüm bağlantılar HTTPS üzerinden yapılır. Hiçbir sistem kusursuz değildir; bir ihlal olursa yasal süreler içinde seni ve ilgili makamları bilgilendiririz. Sunucu, ödeme ve diğer altyapı sağlayıcılarından kaynaklanan kesintilere ilişkin sorumluluk esasları [Kullanım Koşulları](/legal/terms)'nın 9. maddesinde yer alır.

## 10. Değişiklikler
Bu politikayı güncellediğimizde yürürlük tarihini değiştirir, önemli değişiklikleri bildiririz.
