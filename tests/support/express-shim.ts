// Express 5 uyumlu TEST İKAMESİ.
// Bu ortamda npm paketleri kurulamadığı için testler, uygulamanın kullandığı
// Express alt kümesini (Router, use/get/post/put/patch/delete, mount yolları,
// async hata yakalama, hata ara katmanı, json/raw/static, res.cookie/json/status/set)
// birebir taklit eden bu modülle çalışır. Gerçek `express` kuruluysa testler onu kullanır
// (bkz. tests/server/helpers.ts) — GitHub Actions'ta testler gerçek Express ile koşar.
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';

type AnyFn = (...args: any[]) => any;
interface Layer { method?: string; regex: RegExp; keys: string[]; handle: AnyFn & { stack?: unknown }; router: boolean; error: boolean }

function compile(pattern: string, end: boolean) {
  const keys: string[] = [];
  if (!end && (pattern === '/' || pattern === '')) return { regex: /^/, keys };
  const src = pattern
    .replace(/\/$/, '')
    .replace(/[.+*?^${}()|[\]\\]/g, '\\$&')
    .replace(/:(\w+)/g, (_m, k: string) => {
      keys.push(k);
      return '([^/]+)';
    });
  return { regex: new RegExp(`^${src}${end ? '/?$' : '(?=/|$)'}`, 'i'), keys };
}

function pathname(url: string) {
  const i = url.indexOf('?');
  return i < 0 ? url : url.slice(0, i);
}

export function Router(): any {
  const stack: Layer[] = [];
  const router: any = (req: any, res: any, out: AnyFn) => handle(req, res, out);
  router.stack = stack;
  router.use = (...args: any[]) => {
    const mount = typeof args[0] === 'string' ? (args.shift() as string) : '/';
    for (const h of args.flat()) {
      const { regex, keys } = compile(mount, false);
      stack.push({ regex, keys, handle: h, router: Boolean(h.stack), error: !h.stack && h.length === 4 });
    }
    return router;
  };
  for (const m of ['get', 'post', 'put', 'patch', 'delete', 'all']) {
    router[m] = (pattern: string, ...handlers: AnyFn[]) => {
      const { regex, keys } = compile(pattern, true);
      for (const h of handlers.flat()) stack.push({ method: m === 'all' ? undefined : m.toUpperCase(), regex, keys, handle: h, router: false, error: h.length === 4 });
      return router;
    };
  }

  function handle(req: any, res: any, out: AnyFn) {
    let i = 0;
    const next = (err?: unknown) => {
      const layer = stack[i++];
      if (!layer) return out(err);
      const m = layer.regex.exec(pathname(req.url));
      if (!m) return next(err);
      if (layer.method && layer.method !== req.method && !(layer.method === 'GET' && req.method === 'HEAD')) return next(err);
      if (err !== undefined && !layer.error) return next(err);
      if (err === undefined && layer.error) return next();
      if (layer.keys.length) {
        req.params = { ...(req.params ?? {}) };
        layer.keys.forEach((k, idx) => {
          try {
            req.params[k] = decodeURIComponent(m[idx + 1] ?? '');
          } catch {
            req.params[k] = m[idx + 1] ?? '';
          }
        });
      }
      if (layer.router) {
        const removed = m[0];
        const prevUrl = req.url;
        const prevBase = req.baseUrl ?? '';
        const rest = req.url.slice(removed.length);
        req.url = rest.startsWith('/') ? rest : `/${rest}`;
        req.baseUrl = prevBase + removed;
        return layer.handle(req, res, (e?: unknown) => {
          req.url = prevUrl;
          req.baseUrl = prevBase;
          next(e);
        });
      }
      try {
        const ret = layer.error ? layer.handle(err, req, res, next) : layer.handle(req, res, next);
        if (ret && typeof ret.then === 'function') ret.then(undefined, (e: unknown) => next(e ?? new Error('Promise rejected')));
      } catch (e) {
        next(e);
      }
    };
    next();
  }
  return router;
}

function serializeCookie(name: string, value: string, o: any = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${o.path ?? '/'}`];
  if (o.maxAge !== undefined) {
    parts.push(`Max-Age=${Math.floor(o.maxAge / 1000)}`);
    parts.push(`Expires=${new Date(Date.now() + o.maxAge).toUTCString()}`);
  }
  if (o.expires) parts.push(`Expires=${o.expires.toUTCString()}`);
  if (o.httpOnly) parts.push('HttpOnly');
  if (o.secure) parts.push('Secure');
  if (o.sameSite) parts.push(`SameSite=${String(o.sameSite).charAt(0).toUpperCase()}${String(o.sameSite).slice(1).toLowerCase()}`);
  return parts.join('; ');
}

function enhance(req: any, res: any) {
  req.originalUrl = req.url;
  req.baseUrl = '';
  req.params = {};
  Object.defineProperty(req, 'path', { get: () => pathname(req.url), configurable: true });
  Object.defineProperty(req, 'query', {
    get: () => {
      const q: Record<string, unknown> = {};
      for (const [k, v] of new URL(req.url, 'http://x').searchParams) q[k] = k in q ? ([] as unknown[]).concat(q[k], v) : v;
      return q;
    },
    configurable: true,
  });
  req.get = req.header = (name: string) => {
    const v = req.headers[name.toLowerCase()];
    return Array.isArray(v) ? v.join(', ') : v;
  };
  Object.defineProperty(req, 'ip', { get: () => req.socket?.remoteAddress, configurable: true });
  res.status = (code: number) => {
    res.statusCode = code;
    return res;
  };
  res.set = res.header = (field: string | Record<string, string>, value?: string) => {
    if (typeof field === 'object') for (const [k, v] of Object.entries(field)) res.setHeader(k, v);
    else res.setHeader(field, value as string);
    return res;
  };
  res.get = (field: string) => res.getHeader(field);
  const appendCookie = (c: string) => {
    const prev = res.getHeader('Set-Cookie');
    res.setHeader('Set-Cookie', prev ? ([] as string[]).concat(prev as string[], c) : [c]);
  };
  res.cookie = (name: string, value: string, o: any = {}) => {
    appendCookie(serializeCookie(name, value, o));
    return res;
  };
  res.clearCookie = (name: string, o: any = {}) => {
    const { maxAge: _m, expires: _e, ...rest } = o;
    appendCookie(serializeCookie(name, '', { ...rest, expires: new Date(0) }));
    return res;
  };
  res.json = (body: unknown) => {
    const payload = JSON.stringify(body);
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Length', Buffer.byteLength(payload));
    res.end(req.method === 'HEAD' ? undefined : payload);
    return res;
  };
  res.send = (body: string | Buffer) => {
    const buf = typeof body === 'string' ? Buffer.from(body) : body;
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/octet-stream');
    res.setHeader('Content-Length', buf.length);
    res.end(req.method === 'HEAD' ? undefined : buf);
    return res;
  };
  res.sendStatus = (code: number) => res.status(code).send(String(code));
  res.sendFile = (file: string, opts: any = {}, cb?: AnyFn) => {
    stat(file)
      .then((info) => {
        if (opts.headers) for (const [k, v] of Object.entries(opts.headers)) res.setHeader(k, v as string);
        if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
        res.setHeader('Content-Length', info.size);
        createReadStream(file).pipe(res);
        cb?.();
      })
      .catch((e) => (cb ? cb(e) : res.destroy(e)));
  };
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml', '.webmanifest': 'application/manifest+json', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

const parseLimit = (limit: string | number | undefined, fallback: number) => {
  if (typeof limit === 'number') return limit;
  const m = /^(\d+)(kb|mb)?$/i.exec(limit ?? '');
  if (!m) return fallback;
  return Number(m[1]) * (m[2]?.toLowerCase() === 'mb' ? 1024 * 1024 : m[2] ? 1024 : 1);
};

const hasBody = (req: IncomingMessage) => req.headers['transfer-encoding'] !== undefined || (req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0');

function bodyReader(kind: 'json' | 'raw', opts: any = {}) {
  const limit = parseLimit(opts.limit, 100 * 1024);
  const type = opts.type ?? 'application/json';
  return (req: any, _res: any, next: AnyFn) => {
    if (req._bodyRead || !hasBody(req)) return next();
    const ct = String(req.headers['content-type'] ?? '').toLowerCase();
    if (type !== '*/*' && !ct.startsWith(type)) return next();
    req._bodyRead = true;
    const chunks: Buffer[] = [];
    let size = 0;
    let failed = false;
    req.on('data', (c: Buffer) => {
      if (failed) return;
      size += c.length;
      if (size > limit) {
        failed = true;
        next(Object.assign(new Error('request entity too large'), { status: 413, type: 'entity.too.large' }));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (failed) return;
      const buf = Buffer.concat(chunks);
      if (kind === 'raw') {
        req.body = buf;
        return next();
      }
      const text = buf.toString('utf8');
      if (!text.length) {
        req.body = {};
        return next();
      }
      try {
        const parsed = JSON.parse(text);
        if (parsed === null || typeof parsed !== 'object') throw new Error('strict');
        req.body = parsed;
        next();
      } catch {
        next(Object.assign(new Error('invalid json'), { status: 400, type: 'entity.parse.failed' }));
      }
    });
    req.on('error', (e: unknown) => next(e));
  };
}

function serveStatic(root: string, opts: any = {}) {
  const base = path.resolve(root);
  return async (req: any, res: any, next: AnyFn) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    let rel: string;
    try {
      rel = decodeURIComponent(req.path);
    } catch {
      return next();
    }
    const file = path.resolve(base, `.${rel}`);
    if (!file.startsWith(base + path.sep)) return next();
    const info = await stat(file).catch(() => null);
    if (!info?.isFile()) return next();
    res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream');
    res.setHeader('Content-Length', info.size);
    opts.setHeaders?.(res, file, info);
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  };
}

function express(): any {
  const router = Router();
  const app: any = (req: any, res: any) => {
    enhance(req, res);
    router(req, res, (err?: any) => {
      if (res.headersSent) return res.end();
      res.statusCode = err ? err.status ?? 500 : 404;
      res.end(err ? 'Internal Server Error' : `Cannot ${req.method} ${req.path}`);
    });
  };
  for (const m of ['use', 'get', 'post', 'put', 'patch', 'delete', 'all']) app[m] = (...a: unknown[]) => (router[m](...a), app);
  app.settings = {} as Record<string, unknown>;
  app.set = (k: string, v: unknown) => ((app.settings[k] = v), app);
  app.disable = (k: string) => ((app.settings[k] = false), app);
  app.listen = (...args: unknown[]) => http.createServer(app).listen(...(args as [number]));
  app.isShim = true;
  return app;
}
express.Router = Router;
express.json = (opts?: unknown) => bodyReader('json', opts);
express.raw = (opts?: unknown) => bodyReader('raw', opts);
express.static = serveStatic;

export default express;
export type ShimServerResponse = ServerResponse;
