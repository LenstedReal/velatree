# Vela Glow Tree

**velatree.lenstedreal.xyz** (kök çatı site ve yasal metinler: **lenstedreal.xyz**) — gerçek 3D yılbaşı ağacı, hediyeleşme ve mühürlü mektup platformu. Kullanıcı ağacını kurar ve süsler, bağlantısını paylaşır; sevdikleri dallara süs asar, mektup ve kartlı hediye kutusu bırakır. Her şey **1 Ocak 00:00 (Europe/Istanbul)** sunucu saatiyle, aynı anda açılır. Site yalnızca sezonda yaşar: **24 Kasım**'da açılır, **31 Ocak**'ta kapanır; yılın geri kalanında sunucu hiç uyandırılmaz.

## Neler var

| Alan | Ayrıntı |
|---|---|
| **Gerçek 3D** | Kendi yazdığımız WebGL2 motoru (Three.js bu ortamda kurulamadığı için; bağımlılıksız ~60 KB): HDR + MSAA, PBR (GGX) ışıklandırma, ortam yansımaları, gölge haritası, bloom, ACES, prosedürel gökyüzü (kutup ışığı, ay, yıldız, kayan yıldız, gün batımı), GPU parçacıkları (kar, bokeh, kor, duman, pırıltı, sis), örnekleme (instancing), alfa-maske yaprak kartları, rüzgâr salınımı, yanıp sönen ampuller, kalite profilleri ve otomatik düşürme, bağlam kaybı kurtarma, WebGL2 yoksa 2D ışık moduna düşüş |
| **3D varlıklar** | 59 özgün GLB (hepsi bu depoda Python ile üretildi): 5 ağaç, 6 sahne, 9 tepe süsü, 25 süs, 6 hediye, 3 ışık zinciri, 2 sim, 2 etek ve Pırıl (aşamalı aksesuarlar). Dokular prosedürel. `assets/tools` → `npm run assets:build` |
| **3D düzenleyici** | Dala dokunarak süs asma, zemine hediye koyma, sürükleyerek taşıma, döndürme/ölçek, gizle/çoğalt/sil, geri al/yinele (Ctrl+Z), ışık/sim/etek, ağaç/sahne/tepe/gizlilik ayarları, revizyon denetimli otomatik kayıt |
| **Ziyaretçi akışı** | Not / mektup / hediye → süs ya da kutu seç → **ağaçta yerini seç** (dokunmatikte "Burası mı?" onayı) → yaz → mühürle. Misafir de bırakabilir (isteğe bağlı Turnstile) |
| **Yılbaşı açılışı** | Gelen kutusu: zarf animasyonu, hediyede kurdele çözülüp kapak kalkar; ağaçtaki süse dokununca mektup açılır; 1 Ocak'ta e-posta (Worker cron) |
| **Sosyal** | Kullanıcı adı, profil/davet sayfası (`/u/ad`), arkadaşlık istekleri, "yalnızca arkadaşlar" gizliliği, arkadaş ağaçları |
| **Kar taneleri** | Yalnızca kazanılan sezon parası (günlük, ilk ağaç, mesaj, Pırıl ödülleri); satılmaz, kar tanesi koleksiyonunu açar |
| **Pırıl** | Gelen mektuplarla büyüyen kar baykuşu: atkı → bere → fener → taç; ağaçların yanında ziyaretçilere görünür |
| **Keşif** | Keşfet, Top 100 (podyum + sıralama), hikâye görseli (1080×1920 PNG paylaş/indir) |
| **Premium** | Dodo Payments: Premium Deluxe (aylık/sezon aboneliği, her şeyi açar) + tekil premium ürünler; imzalı webhook, iade/iptal |
| **Sezon** | Ortak takvim kodu tarayıcıda, Cloudflare kenarında ve sunucuda aynı: kapalı sezonda kenar 503 döner, Render ve MongoDB uyur |
| **Güvenlik** | Argon2id, sunucu tarafı oturum, CSRF + Origin, sıkı Zod, hız sınırları, AES-256-GCM mühür (AAD), CSP (satır içi betik hash'li), KVKK/GDPR veri indirme ve silme |
| **Yasal** | Kullanım Koşulları, Gizlilik, KVKK Aydınlatma, Çerez, İade ve İptal, Topluluk Kuralları, Veri Saklama; çerez onayı; tek AdSense alanı (Deluxe'te kapalı) |

## Testler
```bash
npm test               # sunucu (Express) + motor birim testleri
npm run typecheck      # sunucu, paylaşılan kod ve 3D motor
npm run assets:validate
npm run build && npm run e2e   # başsız Chrome'da gerçek 3D ile uçtan uca (3 sezon evresi)
```
Uçtan uca test: kayıt → doğrulama → 3D önizlemeli ağaç kurma → düzenleyicide süs asma + ışık + otomatik kayıt → mobil misafir ağaçta yer seçerek mektup ve hediye bırakır → sahip mühürlü görür (içerik ne sayfada ne API'de) → cüzdan → Pırıl → arkadaşlık → Keşfet/Top 100/Premium/yasal → **reveal** evresi → **kapalı sezon** (oturum/sağlık uçları hiç çağrılmaz). Ekran görüntüleri `artifacts/screens/`.

## Mimari
```
Ziyaretçi ─► Cloudflare DNS (IP yok, yalnızca CNAME'ler otomatik)
   ├─ velatree.lenstedreal.xyz → Cloudflare Worker: statik site + açılış ekranı (hiç uyumaz)
   │     └─ /api/* → kenar kapısı (TS): sezon + Turnstile kapısı; kapalıysa 503, değilse → Render (Express 5) → MongoDB Atlas
   ├─ lenstedreal.xyz          → statik çatı site (tanıtım, SSS, yasal metinler, ads.txt; betik/çerez yok)
   └─ assets.lenstedreal.xyz   → Worker → Oracle Object Storage (özel kova, PAR) + kenar önbelleği
                                  └─ cron: 31 Ara 23:50 ısıtma, 00:00 "mektupların açıldı" e-postası
Dodo Payments ─webhook─► /api/v1/billing/webhooks/dodo
```

## Yerelde
```bash
npm install
npm run dev                      # http://127.0.0.1:3000 (bellek DB, e-postalar /api/v1/dev/outbox)
npm run dev -- --season=reveal   # 1 Ocak sonrasını taklit et (open | reveal | closed)
```

## Yayına alma
Ertelenenler (Oracle, AdSense): **[docs/SONRAKI-ADIMLAR.md](docs/SONRAKI-ADIMLAR.md)** · Adım adım: **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** — Cloudflare (Worker'lar + Turnstile, IP girmeden), Render, MongoDB Atlas, Oracle Object Storage, Dodo Payments (`npm run dodo:setup`), e-posta (Resend/Brevo API), AdSense, Turnstile ve yayın öncesi kontrol listesi.

Belgeler: [Mimari](docs/ARCHITECTURE.md) · [Veritabanı](docs/DATABASE.md) · [API](docs/API.md) · [3D motor ve varlıklar](docs/3D.md)
