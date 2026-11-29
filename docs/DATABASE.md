# Veritabanı (MongoDB Atlas)

Tüm kimlikler dize (`_id`: UUID). Mesajlar ve süsler ağaç belgesine gömülmez; ayrı koleksiyonlardadır. Sahibin yerleşimi sınırlı (≤ 400 öğe) tek belgede atomik kaydedilir. İndeksler açılışta idempotent kurulur (elle: `npm run db:indexes`).

| Koleksiyon | Önemli alanlar | İndeksler |
|---|---|---|
| `users` | email, normalizedEmail, **handle**, passwordHash, displayName, avatar, role, emailVerifiedAt, accountStatus, settings, **wallet.balance**, billing.dodoCustomerId | `normalizedEmail` unique · `handle` unique |
| `sessions` | _id = sha256(çerez), userId, csrfToken, expiresAt (7 gün), absoluteExpiresAt (30 gün), ipPrefix | userId · TTL |
| `auth_tokens` | _id = sha256(token), kind, userId, expiresAt, usedAt | userId+kind · TTL |
| `trees` | ownerId, slug, title, modelId, sceneId, topperId, privacy (public/unlisted/**friends**/private), allow*, **seasonId**, releaseAt, revision, stats{ornaments, messages, views, **gifts**} | slug unique · ownerId · privacy+seasonId+stats |
| `tree_layouts` | _id = treeId, items[{uid, catalogId, transform, visible}], revision | — |
| `decorations` | treeId, ownerId, senderId, senderName, messageId, catalogId, **kind** (ornament/gift), transform, status | treeId+createdAt · messageId |
| `messages` | treeId, ownerId, senderId, guest, anonymous, kind (note/letter/**gift**), **giftId**, **sealedContent** (AES-256-GCM, AAD=mesaj kimliği), seasonId, unlockAt, readAt, senderFingerprint | treeId+createdAt · senderId · ownerId |
| `friendships` | _id = sıralı "a:b", users[2], requesterId, receiverId, status (pending/accepted) | users+status · receiverId+status |
| `wallet_transactions` | userId, amount, type, **referenceId** | (userId, referenceId) unique · userId+createdAt |
| `jobs` | _id = iş anahtarı (ör. `notify-unlock:2026`), kilit ve durum | — |
| `entitlements` | _id = userId:sku, kind, status, source (dodo/**snowflakes**), accessUntil, renewing | userId+status · subscriptionId · paymentId |
| `billing_events` | _id = webhook-id, type, outcome | TTL 90 gün |
| `checkouts` | _id = Dodo oturumu, userId, sku | TTL 30 gün |
| `reports` · `blocks` | moderasyon | status+createdAt · ownerId+targetKey unique |

## Transform (3D motorla aynı birimler)
```json
{ "position": { "x": 0.2, "y": 1.5, "z": -0.1 }, "rotation": { "x": 0, "y": 1.2, "z": 0 }, "scale": 1 }
```
Ağaç yereli: Y yukarı, metre. Ortak siluet `r(y) = 0.95 · (1 − y / 2.45)`, gövde 0.3–2.4 m. Süsün `position`'ı asma halkasının noktasıdır; hediyeler `y = 0` zemin halkasına (r ≈ 1.0–1.6) konur. Konum ±50, ölçek 0.2–3 doğrulanır.

## Sezon verisi
Her ağaç ve mesaj kurulduğu sezonun kimliğini (`seasonId`, ör. `2026`) taşır. Yeni sezon açıldığında eski ağaçlar silinmez, "arşiv" olarak görünür ve yeni mesaj kabul etmez. Saklama süreleri: [Veri Saklama](../client/src/legal/retention.md).

## Notlar
- Eşzamanlılık: ağaç güncellemeleri `revision` ile iyimser kilitlenir (çakışmada 409 + istemci yeniden yükler).
- Atlas M0'da otomatik yedek yok: `mongodump` ile düzenli yedek ya da M10+.
- Anahtar döndürme: yeni anahtar `MESSAGE_ENCRYPTION_KEY` + yeni `…_KEY_ID`; eskisi `MESSAGE_ENCRYPTION_PREVIOUS_KEYS`'e.
