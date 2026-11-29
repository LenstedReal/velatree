// Site Worker girişi. Statik dosyalar buraya hiç uğramaz (wrangler.toml → run_worker_first: /api/*);
// yalnızca /api/* istekleri kenar kapısına verilir. Kapı Pages Function biçiminde yazıldığı için
// aynı kod hem burada hem (istenirse) Cloudflare Pages'te çalışır.
import { onRequest } from '../../functions/api/[[path]].ts';

interface AssetsBinding { fetch(request: Request): Promise<Response> }
interface Env { ASSETS: AssetsBinding; [key: string]: unknown }

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      const vars: Record<string, string | undefined> = {};
      for (const [k, v] of Object.entries(env)) if (typeof v === 'string') vars[k] = v;
      return onRequest({ request, env: vars });
    }
    return env.ASSETS.fetch(request);
  },
};
