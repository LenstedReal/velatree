# Çerez Politikası

{{APP_NAME}} yalnızca gerekli olan çerezleri kullanır. Reklam çerezleri **yalnızca açık rızanla** yüklenir ve tercihini dilediğin zaman alt bilgideki "Çerez tercihleri" bağlantısından değiştirebilirsin.

## Zorunlu çerezler
- **vgt_sid** (production'da __Host-vgt_sid) — oturumunu tanır. HttpOnly, Secure ve SameSite=Lax özelliklidir; JavaScript ile okunamaz. Süresi en fazla 30 gündür; 7 gün hareketsizlikte sunucu tarafında geçersiz olur.
- **vgt_gate** — siteye girişteki kısa güvenlik kontrolünü (Cloudflare Turnstile) 12 saat hatırlar; yalnızca sitenin kendi API isteklerinde gönderilir. HttpOnly ve Secure özelliklidir.
- **vgt_g** — Google ile girişte, Google'a gidip dönerken isteğin sana ait olduğunu doğrulayan 10 dakikalık geçici çerez.
- **vgt.consent** (tarayıcı depolaması) — çerez tercihini hatırlar.
- **vgt.quality** (tarayıcı depolaması) — 3D görüntü kalitesi tercihini (otomatik/yüksek/orta/düşük) hatırlar; yalnızca sen seçersen yazılır.
- **vgt.push-ask** (tarayıcı depolaması) — bildirim önerisini kapattığını hatırlar.
- **vgt.after-verify** (tarayıcı depolaması) — kayıttan sonra e-postanı doğrulayınca geldiğin ağaca dönebilmen için; doğrulamada silinir.

Tarayıcı bildirimlerini açarsan, bildirimleri gösterebilmek için tarayıcına sitenin küçük bir hizmet çalışanı (service worker) kaydedilir. Çerez değildir ve veri toplamaz.

Zorunlu çerezler olmadan giriş yapılamaz; bu nedenle rızaya tabi değildir.

## Reklam çerezleri (isteğe bağlı)
Sitenin alt kısmındaki tek reklam alanı **Google AdSense** tarafından sağlanır. Rıza verirsen Google ve iş ortakları, reklam göstermek ve ölçmek için çerez ve benzeri teknolojiler kullanabilir. Türkiye ve diğer ülkelerden gelen ziyaretçilere sitenin kendi çerez penceresi gösterilir; "Kabul et" denmeden reklam kodu yüklenmez. Avrupa Ekonomik Alanı, Birleşik Krallık ve İsviçre'deki ziyaretçilerden rıza, Google'ın sertifikalı onay yönetim platformu (CMP) ile alınır; Google'ın onay mesajı yayındayken bu ziyaretçilere sitenin kendi penceresi ayrıca gösterilmez ve alt bilgideki "Çerez tercihleri" Google'ın penceresini açar. Ziyaretçinin bölgesi, yalnızca bu seçim için Cloudflare'in bildirdiği ülke bilgisinden belirlenir ve saklanmaz. Google'ın veri kullanımı hakkında: [Google İş Ortağı Siteleri](https://policies.google.com/technologies/partner-sites).

Premium Deluxe üyelere reklam ve reklam çerezi yüklenmez.

## Üçüncü taraf kaynaklar
- **Google Fonts** — yazı tiplerinin yüklenmesi sırasında IP adresin Google'a iletilir.
- **Cloudflare** — güvenlik ve performans için zorunlu teknik çerezler kullanabilir.

## Tercihini değiştirme
Alt bilgideki **Çerez tercihleri** bağlantısını kullanabilir veya tarayıcı ayarlarından çerezleri silebilirsin.
