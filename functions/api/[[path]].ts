// Cloudflare Pages Function: /api/* isteklerinin ön kapısı.
//  • /api/v1/season burada, kenarda yanıtlanır — Render'ı hiç uyandırmaz.
//  • Sezon kapalıyken (1 Şubat – 23 Kasım) izinli uçlar dışındaki her istek burada 503 ile
//    kesilir; böylece sunucu ve veritabanı yıl boyu gereksiz yere çalışmaz.
//  • Diğer istekler Render'daki Express API'ye aynı kökenden aktarılır (birinci taraf çerez,
//    CORS yok). Gerçek istemci IP'si ve paylaşılan sır başlıkla iletilir.
// Ortam değişkenleri (Deploy iş akışı GitHub gizlilerinden aktarır): RENDER_API_ORIGIN, EDGE_SHARED_SECRET,
// isteğe bağlı SEASON_* (Render'dakilerle aynı değerler).
import { allowedWhenClosed, rulesFromEnv, seasonInfo, seasonState } from '../../shared/season.ts';

interface Env { RENDER_API_ORIGIN?: string; EDGE_SHARED_SECRET?: string; [key: string]: string | undefined }
interface Ctx { request: Request; env: Env }

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers } });

export async function onRequest({ request, env }: Ctx): Promise<Response> {
  const incoming = new URL(request.url);
  const now = Date.now();
  const season = seasonState(now, rulesFromEnv(env));

  if (incoming.pathname === '/api/v1/season' && (request.method === 'GET' || request.method === 'HEAD')) {
    return json(200, { ...seasonInfo(season), serverTime: now, edge: true });
  }
  if (season.phase === 'closed' && !allowedWhenClosed(request.method, incoming.pathname)) {
    return json(
      503,
      { error: { code: 'SEASON_CLOSED', message: 'Sezon kapalı. Ağaçlar her yıl 24 Kasım’da yeniden yanıyor.', requestId: crypto.randomUUID(), details: { nextOpensAt: new Date(season.nextOpensAt).toISOString() } } },
      { 'Retry-After': String(Math.max(60, Math.ceil((season.nextOpensAt - now) / 1000))) },
    );
  }
  if (!env.RENDER_API_ORIGIN) return json(500, { error: { code: 'EDGE_MISCONFIGURED', message: 'RENDER_API_ORIGIN tanımlı değil.', requestId: crypto.randomUUID() } });

  const target = new URL(incoming.pathname + incoming.search, env.RENDER_API_ORIGIN);
  const headers = new Headers(request.headers);
  headers.set('X-Client-IP', request.headers.get('CF-Connecting-IP') || '');
  headers.set('X-Edge-Auth', env.EDGE_SHARED_SECRET || '');
  headers.set('X-Forwarded-Host', incoming.host);
  headers.set('X-Forwarded-Proto', 'https');
  headers.delete('Host');
  const init: RequestInit = { method: request.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(request.method)) init.body = await request.arrayBuffer();
  try {
    const res = await fetch(target, init);
    const out = new Response(res.body, res);
    out.headers.set('X-Edge', 'vela');
    return out;
  } catch {
    return json(503, { error: { code: 'UPSTREAM_UNAVAILABLE', message: 'Sunucu uyanıyor, birkaç saniye içinde tekrar dene.', requestId: crypto.randomUUID() } }, { 'Retry-After': '3' });
  }
}
