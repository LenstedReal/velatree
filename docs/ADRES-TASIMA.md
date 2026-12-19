# Adres yapısı (Aralık 2026)

lenstedreal.info / nexora.lenstedreal.info düzeninin aynısı; **hiçbir adres başka adrese yönlenmez**:

| Adres | Ne var | Kaynak |
|---|---|---|
| `lenstedreal.xyz` | Kök çatı site: tanıtım, SSS, iletişim, **yasal metinlerin asıl adresi**, `ads.txt`, robots, sitemap. Betik ve çerez yok. | `scripts/build-hub.mjs`, `hub/hub.css`, `edge/hub/wrangler.toml` (Worker `lenstedreal-hub`) |
| `velatree.lenstedreal.xyz` | Uygulama (statik site + `/api` kenar kapısı). Uygulama içindeki `/legal/*` sayfaları kalır, kanonik adresleri köktedir. | `edge/site/wrangler.toml` (Worker `velatree`) |
| `assets.lenstedreal.xyz` | 3D varlıklar | `edge/cloudflare/wrangler.toml` |

Kök site iki dillidir: Türkçe `/` ve `/legal/*`, İngilizce `/en/` ve `/en/legal/*` (hreflang bağlı). Yasal metinlerin tek kaynağı `client/src/legal/*.md`; İngilizce tam çevirileri `client/src/legal/en/*.md` (çelişkide Türkçe esas; test, başlık ve madde sayılarının birebir aynı olduğunu denetler). Türkçe metin değişince İngilizcesi de güncellenmeli. İki sitenin ham HTML'i
JavaScript'siz de okunur (Google OAuth marka doğrulaması ve arama motorları için).

## Geçmiş
19 Aralık 2026'da uygulama bir gece kökte çalıştı (eski adres 301 ile köke gidiyordu); 20 Aralık'ta bu yapıya
dönüldü. Google OAuth redirect URI'leri ve Turnstile her iki adresi de içeriyor; zararsızdır, kalabilir.

## Bu yapıya geçişte elle yapılanlar
1. Cloudflare → lenstedreal.xyz → Rules → Redirect Rules: `velatree-to-root` kuralını sil.
2. Cloudflare → Workers & Pages → `velatree` → Settings → Domains & Routes: `lenstedreal.xyz`'yi kaldır
   (`velatree.lenstedreal.xyz` kalsın). Kök, Deploy'da `lenstedreal-hub` Worker'ına bağlanır.
3. Push → Deploy yeşil.
4. Render → velatree-api → Environment: `APP_BASE_URL=https://velatree.lenstedreal.xyz`; `EXTRA_ORIGINS` silinir.
5. Google Auth Platform → Branding: ana sayfa `https://lenstedreal.xyz`, gizlilik `https://lenstedreal.xyz/legal/privacy`,
   koşullar `https://lenstedreal.xyz/legal/terms` → Verification Center'dan yeniden gönder.
6. Search Console (alan adı mülkü `lenstedreal.xyz`, alt alan adlarını da kapsar): `https://lenstedreal.xyz/sitemap.xml`
   ve `https://velatree.lenstedreal.xyz/sitemap.xml`.
