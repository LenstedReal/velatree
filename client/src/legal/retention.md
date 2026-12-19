# Veri Saklama ve Silme

Verilerini yalnızca gerektiği kadar saklarız. Aşağıdaki süreler sistemde otomatik olarak uygulanır (MongoDB TTL indeksleri ve uygulama içi kontroller).

## Saklama süreleri
- **Hesap verileri** — hesabın silinene kadar.
- **Ağaçlar, süsler, hediyeler ve ağacına bırakılan mesajlar** — ağacı veya hesabını silene kadar. Sezon kapanınca (31 Ocak) silinmez; arşiv olarak kalır.
- **Arkadaşlık kayıtları ve kar tanesi hareketleri** — arkadaşlığı kaldırana veya hesabını silene kadar.
- **Oturumlar** — en fazla 30 gün; 7 gün hareketsizlikte geçersiz olur.
- **Tarayıcı bildirim abonelikleri** — bildirimleri kapatana, çıkış yapana ya da cihaza artık ulaşılamayana kadar.
- **E-posta doğrulama bağlantıları** — 48 saat, tek kullanımlık.
- **Şifre sıfırlama bağlantıları** — 30 dakika, tek kullanımlık.
- **Ödeme olay kayıtları (webhook)** — 90 gün.
- **Ödeme oturumu kayıtları** — 30 gün.
- **Raporlar** — inceleme tamamlanana kadar, en fazla 1 yıl.
- **Sunucu günlükleri** — barındırma sağlayıcısının saklama süresi kadar; parola, çerez, belirteç ve mesaj içeriği asla günlüğe yazılmaz.
- **Muhasebe kayıtları** — ödeme sağlayıcısı, satıcı olarak yasal saklama sürelerine tabidir.

## Hesabını sildiğinde
- Hesabın, ağaçların, ağaçlarına bırakılan tüm mesajlar, hediyeler ve süsler, arkadaşlıkların, kar tanesi bakiyen ve hareketlerin, oturumların, bildirim aboneliklerin, yetkilerin ve engelleme listen **kalıcı olarak silinir**.
- Başkalarının ağaçlarına bıraktığın mesajlar alıcının hediyesi olduğu için silinmez; ancak kimliğinden ayrılır ve **"Anonim"** olarak görünür.
- Yaptığın raporlar kimliğinden ayrılarak saklanır.
- Yenilenen bir Premium Deluxe aboneliğin varsa, tekrar ücretlendirilmemen için önce aboneliğini iptal etmen istenir.

## Sezon dışında
Site 1 Şubat – 23 Kasım arasında kapalıdır; bu dönemde de giriş yapıp verilerini indirebilir veya hesabını silebilirsin (sayfanın üstündeki "Hesabım").

## Verilerini indirme
Ayarlar → **Verilerimi indir** ile hesabın, ağaçların, süs yerleşimlerin, aldığın mesajlar (kilidi açılmış olanların içeriğiyle), gönderdiğin mesajların kayıtları, yetkilerin ve oturumların JSON formatında indirilir. Kilidi henüz açılmamış mesajların içeriği sezon kilidi nedeniyle dosyada yer almaz.

## Yedekler
Veritabanı sağlayıcısının yedekleri (varsa) en fazla 35 gün tutulur ve bu sürenin sonunda kendiliğinden silinir.

İletişim: {{KVKK_EMAIL}}
