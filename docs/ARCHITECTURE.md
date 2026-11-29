# Mimari

## Karar kaydı
| Karar | Seçim | Gerekçe |
|---|---|---|
| Site barındırma | Cloudflare Worker + statik dosyalar | Hiç uyumaz; açılış ekranı Render uyurken de anında açılır. Statik istekler ücretsiz ve sınırsız. |
| Kenar | Kenar kapısı (TypeScript) `/api/*` + Turnstile giriş kapısı | Sezon takvimini kenarda uygular (kapalıyken 503, Render'a hiç gitmez), `/season`'ı kendisi yanıtlar, diğer istekleri aynı kökenden Render'a aktarır (birinci taraf çerez, CORS yok). |
| API | Render, tek Node 22 servisi, **Express 5** | Derlemesiz TypeScript (Node'un yerleşik tip ayıklaması). Express modülü `startServer(express)` ile enjekte edilir: üretimde gerçek Express, paket kurulamayan ortamda uyumlu test ikamesi (`tests/support/express-shim.ts`). CI gerçek Express'le test eder. |
| Veritabanı | MongoDB Atlas, resmi sürücü | Zod zaten doğruluyor; `Collection` arayüzü + bellek adaptörü ile aynı servis kodu testte de çalışır. |
| Sezon | `shared/season.ts` | Tek kaynak: tarayıcı (geri sayım, kapalı sayfa), kenar (kapı) ve sunucu (`seasonGate`, `requirePhase`) aynı fonksiyonu ve aynı izin listesini kullanır. Her yıl kendiliğinden döner. |
| 3D | Kendi WebGL2 motorumuz | Three.js bu ortamda kurulamadı; motor yalnızca ihtiyacımız olanı içerir (~80 KB, gzip ~28 KB) ve ayrı bir paket olarak yalnızca bir 3D sahne açılınca iner. Başsız Chrome'da (SwiftShader) uçtan uca test edilir. |
| 3D varlıklar | Python ile prosedürel GLB üretimi | 59 model, deterministik; doğrulayıcı (bütçe, normal, indeks, roller, manifesto özeti). Lisans sorunu yok. |
| Varlık sunumu | Oracle Object Storage (özel kova) + Cloudflare Worker | Salt-okunur PAR, kenarda kalıcı önbellek, `?v=<özet>` ile önbellek kırma. Worker aynı zamanda sezon cron'unu taşır. |
| Oturum | Sunucu tarafı; çerezde rastgele kimlik, DB'de SHA-256 özeti | İptal edilebilir; DB sızıntısı oturum çalınmasına yol açmaz. |
| Mesaj gizliliği | AES-256-GCM, mesaj kimliği AAD | İçerik DB'de bile okunamaz; kilit sunucu saatine bağlı. |
| Ödeme | Dodo Payments (Merchant of Record) | Vergi/fatura Dodo'da. Webhook tek doğruluk kaynağı, idempotent. |
| Para birimi | Kar taneleri — yalnızca kazanılır | Satılabilir sanal para yasal/ödeme politikası riski taşır; kazanılan para etkileşimi ödüllendirir. |

## İstek akışı
1. Ziyaretçi siteyi açar → Cloudflare HTML'i anında verir; satır içi açılış betiği (CSP hash'li) çalışır, Render uyanırken aynı anda görünmez Turnstile kontrolünü yapar.
2. Betik `GET /api/v1/season` ister → **kenar** yanıtlar. Sezon kapalıysa sunucu hiç uyandırılmaz; React "dinleniyor" sayfasını oturumsuz kabukla çizer.
3. Sezon açıksa `GET /api/v1/health/ready` ile Render uyandırılır (gerçek adımlar ve süre gösterilir, atlanamaz).
4. React paketi `GET /api/v1/session` ile kullanıcıyı, CSRF'i, yetkileri, sezonu ve sunucu saatini alır; yükleme ekranı yıldızı yakıp çekilir.
5. 3D sayfalarda `TreeStage` motor paketini dinamik olarak yükleyip başlatır (vitrin sayfaları motoru hiç indirmez; ana çağrı düğmesinin üzerine gelmek onu önceden ısıtır); modeller varlık manifestosundaki sürümle varlık Worker'ından (ya da sitenin kendi kopyasından) iner.

## 3D motor (client/src/engine)
`gltf.ts` (GLB okuyucu: hiyerarşi, örnekleme, emissive strength) → `assets.ts` (indirme + ilerleme, GPU'ya yükleme, bağlam kaybında yeniden kurma) → `renderer.ts` (gölge → gökyüzü → opak → alfa-maske → parçacık → saydam → MSAA çözümleme → bloom → ACES) → `viewer.ts` (sahne kurulumu, kamera, seçme/yerleştirme ışınları, Pırıl animasyonu, hikâye görseli). Ayrıntı: [3D.md](3D.md).

## Güvenlik katmanları
- Başlıklar: CSP (satır içi betik hash'le; varlık kökeni, AdSense ve Turnstile yalnızca açıkken eklenir), HSTS, nosniff, frame-ancestors none, COOP, Permissions-Policy.
- Girdi: tüm gövdeler `.strict()` Zod; yalnızca JSON (form CSRF'i imkânsız); boyut sınırı.
- Yetki: her sorgu sahiplikle; özel/arkadaş ağaçları yetkisize 404. Yönetici uçları yetkisize 404.
- Kötüye kullanım: IP + hesap hız sınırları, giriş kilidi, misafir parmak izi (ham IP saklanmaz), engelle/raporla, Turnstile.
- Mühür: kilit açılmadan içerik hiçbir yanıtta (sahip ve yönetici dahil) yer almaz; testler sayfa HTML'inde ve API'de denetler.

## Dizinler
```
client/        React arayüz, 3D motor (engine/), bileşenler, sayfalar, yükleme ekranı, stiller, politika metinleri
server/src/    config · http (kit) · db (mongo + memory) · mail · modules/{auth,users,trees,messages,social,wallet,moderation,catalog,billing,system}
shared/        katalog, sezon, Zod şemaları, API tipleri, güvenlik başlıkları, vitrin, varlık manifestosu
assets/tools/  GLB yazıcı, geometri ve doku üreticileri, modeller, sahneler, doğrulayıcı, önizleyici
functions/     Kenar kapısı (sezon, Turnstile kapısı, API köprüsü)
edge/site/     Site Worker'ı (statik site + /api yönlendirmesi)
edge/          Varlık Worker'ı + cron
scripts/       derleme, geliştirme, motor ekran görüntüleri/küçük görseller, Oracle yükleme, Dodo kurulumu
tests/         sunucu + motor testleri (node:test), Playwright uçtan uca
```

## Ölçekleme notu
Hız sınırlayıcı bellek içidir (tek instance). İkinci instance eklenirse paylaşımlı depo (Redis ya da Mongo TTL koleksiyonu) gerekir. 3D tarafında tek ağaçta ~1000 süs örneklemeyle tek çizim çağrısına iner; düşük kalite profili parçacık ve ışık sayısını azaltır.
