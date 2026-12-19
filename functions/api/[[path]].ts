// Kenar kapısı: /api/* isteklerinin ön kapısı (Cloudflare Worker'da çalışır; Pages Function biçimini de destekler).
//  • /api/v1/season burada, kenarda yanıtlanır — Render'ı hiç uyandırmaz.
//  • Sezon kapalıyken (1 Şubat – 23 Kasım) izinli uçlar dışındaki her istek burada 503 ile
//    kesilir; böylece sunucu ve veritabanı yıl boyu gereksiz yere çalışmaz.
//  • Giriş kapısı (Turnstile): TURNSTILE_SECRET_KEY tanımlıysa, ziyaretçi yükleme ekranında kısa
//    insan doğrulamasından geçer; kapı imzalı, HttpOnly bir çerez verir (12 saat). Çerezi olmayan
//    API istekleri Render'a hiç ulaşmadan 403 GATE_REQUIRED ile döner.
//  • Diğer istekler Render'daki Express API'ye aynı kökenden aktarılır (birinci taraf çerez,
//    CORS yok). Gerçek istemci IP'si ve paylaşılan sır başlıkla iletilir.
// Ortam: RENDER_API_ORIGIN, EDGE_SHARED_SECRET, TURNSTILE_SECRET_KEY (Deploy iş akışı aktarır),
// isteğe bağlı SEASON_* (Render'dakilerle aynı değerler).
// Hata metinleri ziyaretçiye gösterilir: sade, teknik terimsiz; kodlar yalnızca uygulama içindir.
import { allowedWhenClosed, rulesFromEnv, seasonInfo, seasonState } from '../../shared/season.ts';

interface Env { RENDER_API_ORIGIN?: string; EDGE_SHARED_SECRET?: string; TURNSTILE_SECRET_KEY?: string; [key: string]: string | undefined }
interface Ctx { request: Request; env: Env }

export const GATE_COOKIE = 'vgt_gate';
export const GATE_TTL_SECONDS = 12 * 60 * 60;
// Kapıdan muaf yollar: sezon bilgisi, kapının kendisi, sağlık yoklaması (yalnızca durum döner,
// X-Gate başlığıyla kapı durumunu bildirir), ödeme bildirimleri ve zamanlanmış görevler.
// Google ile giriş sayfa geçişleridir (fetch değil): Google'dan dönüşte kapı çerezi gönderilmeyebilir; akışı state + PKCE korur.
const GOOGLE_FLOW = /^\/api\/v1\/auth\/google\/(start|callback)$/;
const GATE_FREE = [/^\/api\/v1\/season$/, /^\/api\/v1\/gate$/, /^\/api\/v1\/health\//, /^\/api\/v1\/billing\/webhooks\//, /^\/api\/v1\/internal\//, GOOGLE_FLOW];

// Cloudflare'in doğruladığı arama ve reklam tarayıcıları (Googlebot, Google reklam denetimi) Turnstile'ı geçemez;
// yalnızca okuma isteklerinde kapıdan muaftır. Kategori kullanıcı ajanından değil Cloudflare'in kendi bot
// doğrulamasından gelir, taklit edilemez. Alan hiç gelmezse kapı her zamanki gibi çalışır.
export function verifiedCrawler(request: Request): boolean {
  if (request.method !== 'GET' && request.method !== 'HEAD') return false;
  const category = (request as Request & { cf?: { verifiedBotCategory?: unknown } }).cf?.verifiedBotCategory;
  const c = typeof category === 'string' ? category.toLowerCase() : '';
  return c.startsWith('search engine crawler') || c.startsWith('advertising');
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });
const problem = (status: number, code: string, message: string, headers: Record<string, string> = {}, details?: unknown) =>
  json(status, { error: { code, message, requestId: crypto.randomUUID(), ...(details ? { details } : {}) } }, headers);

// ── İmzalı kapı çerezi: v1.<bitiş-saniye>.<HMAC-SHA256> ─────────────────────────────
const enc = new TextEncoder();
const b64url = (buf: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s: string) => {
  try {
    const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};
async function gateKey(secret: string) {
  // Anahtar, Turnstile gizlisinden türetilir: ayrı bir gizli yönetmeye gerek kalmaz.
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`vela-gate:v1:${secret}`));
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function signGate(secret: string, nowMs: number): Promise<string> {
  const payload = `v1.${Math.floor(nowMs / 1000) + GATE_TTL_SECONDS}`;
  const sig = await crypto.subtle.sign('HMAC', await gateKey(secret), enc.encode(payload));
  return `${payload}.${b64url(sig)}`;
}
export async function gateValid(cookieHeader: string | null, secret: string, nowMs: number): Promise<boolean> {
  const value = (cookieHeader ?? '').split(/;\s*/).find((c) => c.startsWith(`${GATE_COOKIE}=`))?.slice(GATE_COOKIE.length + 1);
  const m = value?.match(/^(v1\.(\d{9,12}))\.([A-Za-z0-9_-]{20,})$/);
  if (!m) return false;
  if (Number(m[2]) * 1000 <= nowMs) return false;
  const sig = fromB64url(m[3] as string);
  if (!sig) return false;
  return crypto.subtle.verify('HMAC', await gateKey(secret), sig, enc.encode(m[1] as string));
}
async function verifyTurnstile(secret: string, token: string, ip: string): Promise<boolean> {
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) }),
      signal: AbortSignal.timeout(8000),
    });
    const out = (await res.json()) as { success?: boolean };
    return out.success === true;
  } catch {
    return false;
  }
}

export async function onRequest({ request, env }: Ctx): Promise<Response> {
  const incoming = new URL(request.url);
  const path = incoming.pathname;
  const now = Date.now();
  const season = seasonState(now, rulesFromEnv(env));
  const ip = request.headers.get('CF-Connecting-IP') || '';

  if (path === '/api/v1/season' && (request.method === 'GET' || request.method === 'HEAD')) {
    return json(200, { ...seasonInfo(season), serverTime: now, edge: true });
  }
  // ── Giriş kapısı (Render'a hiç gitmez) ──
  const gateSecret = env.TURNSTILE_SECRET_KEY || '';
  if (path === '/api/v1/gate') {
    if (request.method !== 'POST') return problem(405, 'METHOD_NOT_ALLOWED', 'Bu işlem burada yapılamaz.', { Allow: 'POST' });
    if (!gateSecret) return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
    const token = typeof body?.token === 'string' ? body.token : '';
    if (!token || token.length > 4096 || !(await verifyTurnstile(gateSecret, token, ip))) {
      return problem(403, 'GATE_FAILED', 'Kısa kontrol tamamlanamadı. Bir kez daha dener misin?');
    }
    return new Response(null, {
      status: 204,
      headers: { 'Cache-Control': 'no-store', 'Set-Cookie': `${GATE_COOKIE}=${await signGate(gateSecret, now)}; Path=/api; Max-Age=${GATE_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax` },
    });
  }
  // Kapı kenarda çalıştığı için kapalı sezonda da açık kalır (hesaba girip veri indirmek için).
  if (season.phase === 'closed' && !allowedWhenClosed(request.method, path)) {
    return problem(
      503,
      'SEASON_CLOSED',
      'Ağaçlar şu an dinleniyor. Yeni sezon her yıl 24 Kasım’da başlıyor.',
      { 'Retry-After': String(Math.max(60, Math.ceil((season.nextOpensAt - now) / 1000))) },
      { nextOpensAt: new Date(season.nextOpensAt).toISOString() },
    );
  }

  let gate: 'off' | 'ok' | 'required' = 'off';
  if (gateSecret && !verifiedCrawler(request)) gate = (await gateValid(request.headers.get('Cookie'), gateSecret, now)) ? 'ok' : 'required';
  if (gate === 'required' && !GATE_FREE.some((r) => r.test(path))) {
    return problem(403, 'GATE_REQUIRED', 'Devam etmeden önce kısa bir kontrol yapalım.', { 'X-Gate': 'required' });
  }

  if (!env.RENDER_API_ORIGIN) return problem(503, 'EDGE_MISCONFIGURED', 'Kısa bir bakım yapıyoruz. Birazdan tekrar dener misin?', { 'Retry-After': '30' });

  const target = new URL(path + incoming.search, env.RENDER_API_ORIGIN);
  const headers = new Headers(request.headers);
  headers.set('X-Client-IP', ip);
  // Ülke (Cloudflare): yalnızca çerez rızası penceresinin seçimi için; saklanmaz.
  headers.set('X-Client-Country', String((request as Request & { cf?: { country?: unknown } }).cf?.country ?? '').slice(0, 2));
  headers.set('X-Edge-Auth', env.EDGE_SHARED_SECRET || '');
  headers.set('X-Forwarded-Host', incoming.host);
  headers.set('X-Forwarded-Proto', 'https');
  headers.delete('Host');
  // Kapı çerezi yalnızca kenarın işidir; sunucuya taşınmaz.
  const cookie = (headers.get('Cookie') ?? '').split(/;\s*/).filter((c) => c && !c.startsWith(`${GATE_COOKIE}=`)).join('; ');
  if (cookie) headers.set('Cookie', cookie);
  else headers.delete('Cookie');
  const init: RequestInit = { method: request.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(request.method)) init.body = await request.arrayBuffer();
  try {
    const res = await fetch(target, init);
    const out = new Response(res.body, res);
    out.headers.set('X-Edge', 'vela');
    out.headers.set('X-Robots-Tag', 'noindex'); // API yanıtları arama sonuçlarına girmez
    if (gate !== 'off') out.headers.set('X-Gate', gate);
    return out;
  } catch {
    // Sayfa geçişinde ham JSON yerine giriş sayfasına dostça bir mesajla dön.
    if (GOOGLE_FLOW.test(path)) return new Response(null, { status: 302, headers: { Location: '/login?google=gecici', 'Cache-Control': 'no-store' } });
    return problem(503, 'UPSTREAM_UNAVAILABLE', 'Ağaçlar uyanıyor. Birkaç saniye sonra tekrar dener misin?', { 'Retry-After': '3', ...(gate !== 'off' ? { 'X-Gate': gate } : {}) });
  }
}
