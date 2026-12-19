# Adres taşıması: velatree.lenstedreal.xyz → lenstedreal.xyz (Aralık 2026)

Site artık ana adreste açılır. Eski adres kapanmaz: paylaşılmış ağaç linkleri, e-postalardaki linkler ve
Dodo webhook'u çalışmaya devam eder.

## Kodda değişenler
- `edge/site/wrangler.toml`: site Worker'ı iki adrese bağlı (`lenstedreal.xyz` + `velatree.lenstedreal.xyz`).
- `edge/cloudflare/*`: varlık Worker'ının izin verdiği köken `https://lenstedreal.xyz`.
- Sunucu: `APP_BASE_URL=https://lenstedreal.xyz`; yeni `EXTRA_ORIGINS=https://velatree.lenstedreal.xyz` eski adreste
  açık kalmış sekmelerden gelen istekleri de kabul eder (Origin koruması).
- Derleme (`PUBLIC_APP_URL`) ve paylaşım görselindeki yazı `lenstedreal.xyz`.

## Elle yapılanlar (sırayla)
1. Cloudflare → Turnstile → `velatree` widget'ı → Hostname Management: `lenstedreal.xyz` ekle (eskisi kalsın).
2. Google Cloud → Google Auth Platform → Clients → `velatree` → Authorized redirect URIs:
   `https://lenstedreal.xyz/api/v1/auth/google/callback` ekle (eskisi kalsın). Branding'de ana sayfa / gizlilik /
   koşullar adresleri `https://lenstedreal.xyz/...` olur.
3. Cloudflare → lenstedreal.xyz → DNS: `lenstedreal.xyz` `A 192.0.2.1` kaydını sil. Rules → Redirect Rules: kökü
   velatree'ye yönlendiren kuralı sil.
4. Push → GitHub Actions Deploy yeşil (Worker kök adrese kendiliğinden bağlanır).
5. Render → velatree-api → Environment: `APP_BASE_URL=https://lenstedreal.xyz`, `EXTRA_ORIGINS=https://velatree.lenstedreal.xyz`.
   GitHub → Settings → Variables: `PUBLIC_APP_URL` tanımlıysa `https://lenstedreal.xyz` yap ve Deploy'u yeniden çalıştır.
6. Cloudflare → lenstedreal.xyz → Rules → Redirect Rules → yeni kural: Hostname equals `velatree.lenstedreal.xyz`
   **ve** URI Path does not start with `/api/` → Dynamic `concat("https://lenstedreal.xyz", http.request.uri.path)`,
   301, sorgu dizesini koru.
7. Dodo → Webhooks: endpoint'i `https://lenstedreal.xyz/api/v1/billing/webhooks/dodo` yap (eskisi de çalışır).
