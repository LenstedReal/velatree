// assets.lenstedreal.xyz → Oracle Object Storage (özel kova, salt-okunur PAR bağlantısı) + sezon zamanlayıcısı.
//  • fetch: 3D modeller, dokular ve küçük görseller Cloudflare kenarında önbelleğe alınır;
//    Oracle'a yalnızca ilk istekte gidilir. Dosya adları sürüm özetiyle (?v=) değişir.
//  • scheduled: 1 Ocak 00:00 (İstanbul) öncesi sunucuyu ısıtır ve "mektupların açıldı"
//    e-postalarını tetikler (iş idempotent; tekrar çağrılması güvenlidir).
// Gizli değerler: ORACLE_PAR_PREFIX, CRON_SECRET (npx wrangler secret put …)
const TYPES = { glb: 'model/gltf-binary', ktx2: 'image/ktx2', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', json: 'application/json', hdr: 'application/octet-stream' };

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });
    if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method Not Allowed', { status: 405 });
    const url = new URL(request.url);
    const key = url.pathname.replace(/^\/+/, '');
    if (!/^[a-z0-9_\-/]+\.(glb|ktx2|png|jpg|webp|json|hdr)$/i.test(key) || key.includes('..')) return new Response('Not Found', { status: 404 });
    // Oracle kurulmadıysa (ORACLE_PAR_PREFIX yok) çökmek yerine 404: site varlıkları kendi /assets adresinden sunar.
    if (!env.ORACLE_PAR_PREFIX) return new Response('Not Found', { status: 404, headers: cors(env) });
    const cache = caches.default;
    const cacheKey = new Request(url.toString(), { method: 'GET' });
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
    let origin;
    try {
      origin = await fetch(env.ORACLE_PAR_PREFIX + encodeURI(key), { cf: { cacheTtl: 31536000, cacheEverything: true } });
    } catch {
      return new Response('Bad Gateway', { status: 502, headers: cors(env) });
    }
    if (!origin.ok) return new Response('Not Found', { status: origin.status === 404 ? 404 : 502, headers: cors(env) });
    const headers = new Headers({
      ...cors(env),
      'Content-Type': TYPES[key.split('.').pop().toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'public, max-age=31536000, immutable',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'X-Content-Type-Options': 'nosniff',
      'Timing-Allow-Origin': env.ALLOWED_ORIGIN || 'https://velatree.lenstedreal.xyz',
    });
    const response = new Response(origin.body, { status: 200, headers });
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
  },

  async scheduled(event, env, ctx) {
    const site = env.SITE_ORIGIN || 'https://velatree.lenstedreal.xyz';
    // 31 Aralık 20:50 UTC (23:50 İstanbul): sunucuyu uyandır; 21:00 ve sonrası: bildirim işini tetikle.
    if (event.cron === '50 20 31 12 *') {
      ctx.waitUntil(wake(site));
      return;
    }
    ctx.waitUntil(notifyUnlock(site, env.CRON_SECRET));
  },
};

const UA = { 'User-Agent': 'vela-cron' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Ücretsiz Render sunucusu uyuyorsa ilk istek zaman aşımına uğrayabilir: hazır olana kadar (en çok ~2 dk) yokla.
export async function wake(site, tries = 12, waitMs = 10_000) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`${site}/api/v1/health/ready`, { headers: UA, signal: AbortSignal.timeout(20_000) });
      if (r.ok) return true;
    } catch { /* uyanıyor */ }
    await sleep(waitMs);
  }
  return false;
}

// Önce sunucuyu uyandırır, sonra işi tetikler; sunucu hatasında iki kez daha dener (iş idempotent).
export async function notifyUnlock(site, secret, { waitMs = 30_000, wakeTries = 12, wakeWaitMs = 10_000 } = {}) {
  await wake(site, wakeTries, wakeWaitMs);
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(`${site}/api/v1/internal/notify-unlock`, { method: 'POST', headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json', Origin: site, ...UA }, body: '{}' });
      console.log('notify-unlock', r.status, attempt);
      if (r.status < 500) return r.status;
    } catch (e) {
      console.log('notify-unlock hata', String(e), attempt);
    }
    if (attempt < 3) await sleep(waitMs * attempt);
  }
  return 0;
}

function cors(env) {
  return { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || 'https://velatree.lenstedreal.xyz', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
}
