# API (`/api/v1`)

Hata biçimi: `{ "error": { "code", "message", "requestId", "details?", "fields?" } }`. Değiştirici isteklerde oturum varsa `X-CSRF-Token` zorunlu; gövde `application/json` olmalı (değilse 415).

**Sezon kapısı:** her istek sezon evresine göre süzülür. `open` (24 Kas – 31 Ara) her şey açık · `reveal` (1 – 31 Oca) yeni ağaç/mesaj/hediye/ödeme yok, okuma ve düzenleme açık · `closed` (1 Şub – 23 Kas) yalnızca aşağıda ☾ ile işaretli uçlar çalışır, diğerleri `503 SEASON_CLOSED` (`details.nextOpensAt`). Kapalı sezonda bu kesme Cloudflare kenarında yapılır; Render hiç uyandırılmaz.

| Yöntem | Yol | Yetki · evre | Açıklama |
|---|---|---|---|
| GET | /season ☾ | — | Sezon evresi ve tarihleri (kenarda yanıtlanır) |
| GET | /health/live ☾ · /health/ready ☾ | — | Süreç / veritabanı hazır mı |
| GET | /session ☾ | — | Kullanıcı, CSRF, yetkiler, sezon, sunucu saati |
| POST | /auth/register | — · closed hariç | 201 + oturum; benzersiz `handle` üretilir |
| POST | /auth/login ☾ · /auth/logout ☾ · /auth/logout-all | | 5 hatada 15 dk kilit |
| POST | /auth/verify-email ☾ · /auth/resend-verification | | Tek kullanımlık, 48 saat |
| POST | /auth/forgot-password ☾ · /auth/reset-password ☾ · /auth/change-password | | Sıfırlamada tüm oturumlar kapanır |
| GET · DELETE | /auth/sessions · /auth/sessions/:id | üye | Cihazlar |
| PATCH | /users/me | üye | Ad, kullanıcı adı (`HANDLE_TAKEN`), avatar, ayarlar |
| GET | /users/by-handle/:handle | — | Profil, arkadaşlık durumu, görünür ağaçlar |
| GET | /users/me/export ☾ | üye | JSON veri dışa aktarımı |
| DELETE | /users/me ☾ | üye + şifre + "SİL" | Yenilenen abonelikte 409 |
| GET | /trees/mine | üye | Tüm sezonlar (arşiv dahil) |
| GET | /trees/discover?sort&page | — | Bu sezonun herkese açık ağaçları |
| GET | /trees/top | — | Top 100 (süs, sonra ziyaret) |
| POST | /trees | doğrulanmış üye · open | Katalog, premium ve sezon başına sınır; ilk ağaç +20 ❄ |
| GET | /trees/:slug | gizliliğe göre | Ağaç + yerleşim + izleyici + sahibin Pırıl aşaması |
| PATCH · DELETE | /trees/:id | sahip · open/reveal | `expectedRevision` ile iyimser kilit |
| PUT | /trees/:id/layout | sahip · open/reveal | Tüm yerleşim (≤400), revizyon kontrolü |
| GET | /trees/:slug/ornaments | gizliliğe göre | Süs ve hediyeler (içeriksiz; sahibe `messageId`) |
| POST | /trees/:slug/messages | misafir/üye · open | Not/mektup/hediye; konum (transform) isteğe bağlı; AES-256-GCM |
| GET | /trees/:slug/messages?page&kind | sahip | 7'li sayfa; kilitliyken içeriksiz |
| GET | /messages/sent?page | üye | Gönderdiklerim (içeriksiz) |
| GET | /messages/:id | sahip | Kilitliyse 423 + `unlockAt` |
| PATCH · DELETE | /messages/:id | sahip | Gizle/göster · kalıcı sil |
| POST | /reports · GET/POST/DELETE /blocks | | Raporla, engelle |
| GET | /friends | üye | İstekler, arkadaşlar, arkadaş ağaçları |
| POST | /friends/requests | doğrulanmış üye · open/reveal | `{handle}`; karşı istek varsa otomatik kabul |
| POST | /friends/:userId/respond | üye | `{accept}` |
| DELETE | /friends/:userId | üye | Arkadaşlığı kaldır / isteği geri çek |
| GET | /wallet | üye | Bakiye, günlük durum, son hareketler |
| POST | /wallet/daily | üye · open/reveal | +10 ❄ (İstanbul gününe göre bir kez) |
| POST | /wallet/unlock | üye · open/reveal | `{itemId}` kar tanesi koleksiyonundan öğe aç |
| GET | /character · POST /character/claim | üye | Pırıl aşaması ve ödülleri |
| GET | /catalog | — | Öğeler + kullanılabilirlik + planlar |
| GET | /billing/entitlements ☾ | üye | Yetkiler |
| POST | /billing/checkout | doğrulanmış üye · open | Dodo checkout URL'si |
| POST | /billing/portal ☾ | üye | Dodo müşteri portalı |
| POST | /billing/webhooks/dodo ☾ | imza | Standard Webhooks, idempotent |
| POST | /internal/notify-unlock ☾ | `Bearer CRON_SECRET` | 1 Ocak e-postaları; iş kilidiyle idempotent |
| GET | /admin/reports · PATCH /admin/reports/:id · POST /admin/users/:id/suspend | admin | Rapor kuyruğu (mühürlü içerik görünmez) |

## Dodo olayları
`payment.succeeded` (tekil ürün verir) · `refund.succeeded` (geri alır) · `subscription.active/renewed/updated/plan_changed` (Deluxe) · `subscription.cancelled` (dönem sonuna kadar) · `subscription.expired/failed/on_hold/paused` (kapatır) · `dispute.opened` (günlüğe). Kullanıcı eşleştirme: `metadata.uid` → yoksa müşteri e-postası.

## Kar taneleri
Yalnızca kazanılır, satılmaz: günlük +10 · ilk ağaç +20 · mesaj bırakma +2 (günde 5) · mesaj alma +1 (günde 20) · Pırıl aşamaları +15/30/60/120. Her ödül `(userId, referenceId)` benzersiz anahtarıyla bir kez yazılır; harcama önce referansı yazar, sonra koşullu düşer (yarış durumunda çift harcama olmaz).
