// İstemci çekirdeği: yapılandırma, tipli API istemcisi, oturum, yönlendirici, bildirimler.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type CSSProperties, type ReactNode, type MouseEvent } from 'react';
import type { SessionPayload } from '../../../shared/types.ts';

declare const __PUBLIC__: {
  APP_NAME: string; APP_URL: string; SUPPORT_EMAIL: string; ASSETS_BASE_URL: string; ADSENSE_CLIENT: string; ADSENSE_SLOT_FOOTER: string; ADSENSE_CMP: boolean;
  LEGAL_NAME: string; LEGAL_ADDRESS: string; LEGAL_EMAIL: string; KVKK_EMAIL: string; VERSION: string; TURNSTILE_SITE_KEY: string;
};
export const PUBLIC = __PUBLIC__;

/** 3D varlık (model, doku, küçük görsel) adresi: Oracle Object Storage önündeki Worker ya da sitenin kendi kopyası. */
export const assetUrl = (rel: string) => `${PUBLIC.ASSETS_BASE_URL.replace(/\/$/, '')}/${rel.replace(/^\//, '')}`;

// ── API ────────────────────────────────────────────────────────────
export class ApiError extends Error {
  status: number; code: string; details: unknown; fields: Array<{ path: string; message: string }>; requestId?: string;
  constructor(status: number, code: string, message: string, details?: unknown, fields: Array<{ path: string; message: string }> = [], requestId?: string) {
    super(message); this.status = status; this.code = code; this.details = details; this.fields = fields; this.requestId = requestId;
  }
}

let csrfToken: string | null = null;
let serverOffset = 0;
export const setCsrf = (t: string | null) => { csrfToken = t; };
export const serverNow = () => Date.now() + serverOffset;
export const syncServerTime = (serverTime: number) => { serverOffset = serverTime - Date.now(); };

// Kapı çerezi (12 saat) dolarsa kısa kontrol sayfadan çıkmadan yenilenir ve istek bir kez tekrarlanır.
export async function api<T>(method: string, path: string, body?: unknown, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<T> {
  try {
    return await apiOnce<T>(method, path, body, opts);
  } catch (err) {
    if (!(err instanceof ApiError) || err.code !== 'GATE_REQUIRED' || !PUBLIC.TURNSTILE_SITE_KEY) throw err;
    const { ensureGate } = await import('./gate.ts');
    await ensureGate(PUBLIC.TURNSTILE_SITE_KEY).catch(() => { throw new ApiError(403, 'GATE_FAILED', 'Kısa kontrol tamamlanamadı. Sayfayı yenileyip tekrar dener misin?'); });
    return apiOnce<T>(method, path, body, opts);
  }
}

async function apiOnce<T>(method: string, path: string, body?: unknown, opts: { timeoutMs?: number; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (csrfToken && method !== 'GET') headers['X-CSRF-Token'] = csrfToken;
  const attempts = method === 'GET' ? 3 : 1; // yalnızca güvenli istekler otomatik yeniden denenir
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const signals = [AbortSignal.timeout(opts.timeoutMs ?? 20_000), ...(opts.signal ? [opts.signal] : [])];
      const res = await fetch(`/api/v1${path}`, { method, headers, credentials: 'same-origin', body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.any(signals) });
      const text = await res.text();
      const json = text ? JSON.parse(text) : null;
      if (json?.csrfToken !== undefined) csrfToken = json.csrfToken;
      if (json?.session?.csrfToken !== undefined) csrfToken = json.session.csrfToken;
      if (typeof json?.serverTime === 'number') syncServerTime(json.serverTime);
      if (!res.ok) {
        const e = json?.error ?? {};
        throw new ApiError(res.status, e.code ?? 'HTTP_ERROR', e.message ?? 'Bir şeyler ters gitti.', e.details, e.fields ?? [], e.requestId);
      }
      return json as T;
    } catch (err) {
      lastError = err;
      const retriable = !(err instanceof ApiError) || [502, 503, 504].includes(err.status);
      if (!retriable || i === attempts - 1 || opts.signal?.aborted) break;
      await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
  if (lastError instanceof ApiError) throw lastError;
  throw new ApiError(0, 'NETWORK', navigator.onLine ? 'Şu an bağlanamadık. Birazdan tekrar dener misin?' : 'İnternet bağlantın kopmuş gibi görünüyor.');
}

// Ziyaretçiye teknik ayrıntı gösterilmez: bilinen durumlar sade cümlelere çevrilir.
const FRIENDLY: Record<string, string> = {
  HTTP_ERROR: 'Bir şeyler ters gitti. Birazdan tekrar dener misin?',
  INTERNAL: 'Bir şeyler ters gitti. Birazdan tekrar dener misin?',
  INTERNAL_ERROR: 'Bir şeyler ters gitti. Birazdan tekrar dener misin?',
  UPSTREAM_UNAVAILABLE: 'Ağaçlar uyanıyor. Birkaç saniye sonra tekrar dener misin?',
  EDGE_MISCONFIGURED: 'Kısa bir bakım yapıyoruz. Birazdan tekrar dener misin?',
  EDGE_REQUIRED: 'Kısa bir bakım yapıyoruz. Birazdan tekrar dener misin?',
  GATE_REQUIRED: 'Kısa bir bakım yapıyoruz. Birazdan tekrar dener misin?',
};
export const errorText = (e: unknown) => {
  if (!(e instanceof ApiError)) return 'Bir şeyler ters gitti. Birazdan tekrar dener misin?';
  if (e.code === 'NETWORK') return e.message;
  return FRIENDLY[e.code] ?? (e.status >= 500 && !e.message ? FRIENDLY.HTTP_ERROR! : e.message);
};

// ── Oturum ─────────────────────────────────────────────────────────
interface SessionCtx { session: SessionPayload | null; refresh(): Promise<void>; set(s: SessionPayload): void; logout(): Promise<void> }
const SessionContext = createContext<SessionCtx | null>(null);

export function SessionProvider({ initial, children }: { initial: SessionPayload | null; children: ReactNode }) {
  const [session, setSession] = useState<SessionPayload | null>(initial);
  const set = useCallback((s: SessionPayload) => { setCsrf(s.csrfToken); syncServerTime(s.serverTime); setSession(s); }, []);
  const refresh = useCallback(async () => { set(await api<SessionPayload>('GET', '/session')); }, [set]);
  const logout = useCallback(async () => {
    await import('./push.ts').then((m) => m.forgetDevice()).catch(() => {}); // bu cihaz artık bu hesabın bildirimlerini almasın
    await api('POST', '/auth/logout', {});
    await refresh();
  }, [refresh]);
  // Giriş yapılınca: bu cihazda bildirim izni ve aboneliği varsa sunucudaki kaydı tazele.
  const userId = session?.user?.id;
  useEffect(() => {
    if (userId && session?.features.push) void import('./push.ts').then((m) => m.syncPush()).catch(() => {});
  }, [userId]); // eslint-disable-line react-hooks/exhaustive-deps
  const value = useMemo(() => ({ session, refresh, set, logout }), [session, refresh, set, logout]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('SessionProvider eksik');
  return ctx;
}

// ── Yönlendirici (History API) ─────────────────────────────────────
const listeners = new Set<() => void>();
export function navigate(to: string, replace = false) {
  if (replace) history.replaceState(null, '', to); else history.pushState(null, '', to);
  listeners.forEach((l) => l());
  window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
}
export function useLocation() {
  const [loc, setLoc] = useState(() => ({ path: location.pathname, search: location.search }));
  useEffect(() => {
    const update = () => setLoc({ path: location.pathname, search: location.search });
    listeners.add(update);
    addEventListener('popstate', update);
    return () => { listeners.delete(update); removeEventListener('popstate', update); };
  }, []);
  return loc;
}
export function matchRoute(pattern: string, path: string): Record<string, string> | null {
  const keys: string[] = [];
  const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_m, k: string) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  const m = re.exec(path);
  if (!m) return null;
  return Object.fromEntries(keys.map((k, i) => [k, decodeURIComponent(m[i + 1] ?? '')]));
}
export function Link({ to, children, className, style, ...rest }: { to: string; children: ReactNode; className?: string; style?: CSSProperties; 'aria-current'?: 'page' | undefined; onClick?: () => void; onPointerEnter?: () => void; onFocus?: () => void }) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    rest.onClick?.();
    navigate(to);
  };
  return <a href={to} className={className} style={style} aria-current={rest['aria-current']} onClick={onClick} onPointerEnter={rest.onPointerEnter} onFocus={rest.onFocus}>{children}</a>;
}

// ── Bildirimler ────────────────────────────────────────────────────
interface Toast { id: number; kind: 'info' | 'success' | 'error'; text: string }
const ToastContext = createContext<(kind: Toast['kind'], text: string) => void>(() => {});
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((kind: Toast['kind'], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x.slice(-3), { id, kind, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), 5200);
  }, []);
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast glass toast--${t.kind}`}>
            <span aria-hidden="true">{t.kind === 'success' ? '✦' : t.kind === 'error' ? '!' : 'i'}</span>
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}
export const useToast = () => useContext(ToastContext);

// ── Yardımcılar ────────────────────────────────────────────────────
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; error: ApiError | null; loading: boolean }>({ data: null, error: null, loading: true });
  const run = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null }));
    fn().then((data) => setState({ data, error: null, loading: false })).catch((error) => setState({ data: null, error: error instanceof ApiError ? error : new ApiError(0, 'UNKNOWN', String(error)), loading: false }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => { run(); }, [run]);
  return { ...state, reload: run, setData: (d: T) => setState({ data: d, error: null, loading: false }) };
}

export function useTitle(title: string) {
  useEffect(() => { document.title = `${title} · ${PUBLIC.APP_NAME}`; }, [title]);
}

export function useOnline() {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true); const off = () => setOnline(false);
    addEventListener('online', on); addEventListener('offline', off);
    return () => { removeEventListener('online', on); removeEventListener('offline', off); };
  }, []);
  return online;
}

export const formatDate = (iso: string) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }).format(new Date(iso));
export const formatDay = (iso: string) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', timeZone: 'Europe/Istanbul' }).format(new Date(iso));

// ── Çerez onayı (AdSense yalnızca açık rıza ile yüklenir) ──────────
export type Consent = { ads: boolean; version: 1; at: string } | null;
const CONSENT_KEY = 'vgt.consent';
export function readConsent(): Consent {
  try { const v = JSON.parse(localStorage.getItem(CONSENT_KEY) ?? 'null'); return v?.version === 1 ? v : null; } catch { return null; }
}
export function writeConsent(ads: boolean): Consent {
  const c = { ads, version: 1 as const, at: new Date().toISOString() };
  try { localStorage.setItem(CONSENT_KEY, JSON.stringify(c)); } catch { /* gizli mod */ }
  dispatchEvent(new Event('consent:change'));
  return c;
}

// ── Sezon ─────────────────────────────────────────────────────────
export function useSeason() {
  const { session } = useSession();
  const s = session?.season;
  return {
    season: s,
    phase: s?.phase ?? 'open',
    open: s?.phase === 'open',
    reveal: s?.phase === 'reveal',
    closed: s?.phase === 'closed',
    unlocked: Boolean(s?.unlocked),
  };
}

export const formatShort = (iso: string) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Istanbul' }).format(new Date(iso));

export function formatRelative(iso: string) {
  const diff = (Date.parse(iso) - serverNow()) / 1000;
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat('tr', { numeric: 'auto' });
  if (abs < 60) return rtf.format(Math.round(diff), 'second');
  if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
  return rtf.format(Math.round(diff / 86400), 'day');
}

// ── Paylaşım ─────────────────────────────────────────────────────
export async function shareLink(url: string, title: string, text: string): Promise<'shared' | 'copied' | 'cancelled'> {
  try {
    if (navigator.share) { await navigator.share({ title, text, url }); return 'shared'; }
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    try { await navigator.clipboard.writeText(url); return 'copied'; } catch { return 'cancelled'; }
  }
}

// ── 3D kalite tercihi (cihazda saklanır) ─────────────────────────
export type QualityPref = 'auto' | 'low' | 'medium' | 'high';
export function readQuality(): QualityPref {
  try { const v = localStorage.getItem('vgt.quality'); return v === 'low' || v === 'medium' || v === 'high' ? v : 'auto'; } catch { return 'auto'; }
}
export function writeQuality(q: QualityPref) {
  try { localStorage.setItem('vgt.quality', q); } catch { /* gizli mod */ }
  dispatchEvent(new Event('quality:change'));
}

export function useMedia(query: string) {
  const [match, setMatch] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => setMatch(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, [query]);
  return match;
}
