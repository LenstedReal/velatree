// Sezon takvimi — her yıl kendiliğinden döner, elle tarih girmek gerekmez.
//   Açılış  : yılbaşından 1 ay 1 hafta önce → 24 Kasım 00:00 (İstanbul)
//   Kilit   : 1 Ocak 00:00 (İstanbul) — mektuplar ve hediyeler açılır
//   Kapanış : 31 Ocak 23:59:59 (İstanbul) — okuma dönemi biter, site bir sonraki sezona kadar kapanır
// Aynı fonksiyon Cloudflare kenarında, Express'te ve tarayıcıda çalışır.

export type SeasonPhase = 'open' | 'reveal' | 'closed';

export interface SeasonWindow {
  id: string;
  opensAt: number;
  unlockAt: number;
  closesAt: number;
}

export interface SeasonState extends SeasonWindow {
  phase: SeasonPhase;
  now: number;
  nextOpensAt: number;
}

export interface SeasonRules {
  utcOffsetMinutes: number;
  openMonth: number;
  openDay: number;
  closeMonth: number;
  closeDay: number;
  override?: SeasonWindow | null;
}

export const DEFAULT_SEASON_RULES: SeasonRules = { utcOffsetMinutes: 180, openMonth: 11, openDay: 24, closeMonth: 1, closeDay: 31, override: null };

const local = (y: number, m: number, d: number, h: number, mi: number, s: number, offsetMin: number) => Date.UTC(y, m - 1, d, h, mi, s) - offsetMin * 60_000;

// "Y sezonu" = Y yılının Kasım'ında açılan ve Y+1'in 1 Ocak'ında kilidi kalkan sezon.
export function seasonForYear(year: number, rules: SeasonRules = DEFAULT_SEASON_RULES): SeasonWindow {
  const off = rules.utcOffsetMinutes;
  return {
    id: String(year),
    opensAt: local(year, rules.openMonth, rules.openDay, 0, 0, 0, off),
    unlockAt: local(year + 1, 1, 1, 0, 0, 0, off),
    closesAt: local(year + 1, rules.closeMonth, rules.closeDay, 23, 59, 59, off) + 999,
  };
}

function phaseOf(w: SeasonWindow, now: number): SeasonPhase | null {
  if (now >= w.opensAt && now < w.unlockAt) return 'open';
  if (now >= w.unlockAt && now <= w.closesAt) return 'reveal';
  return null;
}

export function seasonState(now: number, rules: SeasonRules = DEFAULT_SEASON_RULES): SeasonState {
  if (rules.override) {
    const phase = phaseOf(rules.override, now);
    if (phase) return { ...rules.override, phase, now, nextOpensAt: rules.override.opensAt };
    if (now < rules.override.opensAt) return { ...rules.override, phase: 'closed', now, nextOpensAt: rules.override.opensAt };
  }
  const year = new Date(now + rules.utcOffsetMinutes * 60_000).getUTCFullYear();
  for (const w of [seasonForYear(year - 1, rules), seasonForYear(year, rules)]) {
    const phase = phaseOf(w, now);
    if (phase) return { ...w, phase, now, nextOpensAt: w.opensAt };
  }
  const current = seasonForYear(year, rules);
  const next = now < current.opensAt ? current : seasonForYear(year + 1, rules);
  return { ...next, phase: 'closed', now, nextOpensAt: next.opensAt };
}

export const PHASE_LABEL: Record<SeasonPhase, string> = {
  open: 'Sezon açık — ağaçlar süsleniyor',
  reveal: 'Mektuplar açıldı — okuma zamanı',
  closed: 'Sezon kapalı',
};

// ── Ortak yardımcılar: sunucu, Cloudflare kenarı ve tarayıcı aynı tanımları kullanır ──

/** Sezon kapalıyken (1 Şubat – 23 Kasım) bile çalışması gereken uçlar: hesap, veri, ödeme portalı, sağlık, web kancaları. */
export const CLOSED_ALLOW: ReadonlyArray<readonly [string, RegExp]> = [
  ['GET', /^\/api\/v1\/(season|session|health\/(live|ready)|dev\/outbox)$/],
  ['GET', /^\/api\/v1\/auth\/google\/(start|callback)$/],
  ['POST', /^\/api\/v1\/auth\/(login|logout|forgot-password|reset-password|verify-email)$/],
  ['GET', /^\/api\/v1\/users\/me\/export$/],
  ['DELETE', /^\/api\/v1\/users\/me$/],
  ['GET', /^\/api\/v1\/billing\/entitlements$/],
  ['POST', /^\/api\/v1\/billing\/portal$/],
  ['POST', /^\/api\/v1\/billing\/webhooks\/dodo$/],
  ['POST', /^\/api\/v1\/internal\/notify-unlock$/],
];

export const allowedWhenClosed = (method: string, path: string) => CLOSED_ALLOW.some(([m, re]) => m === method && re.test(path));

export interface SeasonInfoShape {
  id: string;
  phase: SeasonPhase;
  opensAt: string;
  unlockAt: string;
  closesAt: string;
  nextOpensAt: string;
  timezone: string;
  unlocked: boolean;
}

export function seasonInfo(s: SeasonState, timezone = 'Europe/Istanbul'): SeasonInfoShape {
  return {
    id: s.id,
    phase: s.phase,
    opensAt: new Date(s.opensAt).toISOString(),
    unlockAt: new Date(s.unlockAt).toISOString(),
    closesAt: new Date(s.closesAt).toISOString(),
    nextOpensAt: new Date(s.nextOpensAt).toISOString(),
    timezone,
    unlocked: s.now >= s.unlockAt,
  };
}

/** Ortam değişkenlerinden kurallar (Render ve Cloudflare Pages aynı adları kullanır). */
export function rulesFromEnv(env: Record<string, string | undefined>): SeasonRules {
  const md = (v: string | undefined, d: string) => (v && /^\d{2}-\d{2}$/.test(v) ? v : d);
  const open = md(env.SEASON_OPEN_MONTH_DAY, '11-24');
  const close = md(env.SEASON_CLOSE_MONTH_DAY, '01-31');
  const offset = Number(env.SEASON_UTC_OFFSET_MINUTES ?? 180);
  const t = (v: string | undefined) => (v ? Date.parse(v) : NaN);
  const o = t(env.SEASON_OVERRIDE_OPENS_AT), u = t(env.SEASON_OVERRIDE_UNLOCK_AT), c = t(env.SEASON_OVERRIDE_CLOSES_AT);
  return {
    utcOffsetMinutes: Number.isFinite(offset) ? offset : 180,
    openMonth: Number(open.slice(0, 2)),
    openDay: Number(open.slice(3)),
    closeMonth: Number(close.slice(0, 2)),
    closeDay: Number(close.slice(3)),
    override: Number.isFinite(o) && Number.isFinite(u) && Number.isFinite(c) && o < u && u < c ? { id: `ozel-${new Date(o).getUTCFullYear()}`, opensAt: o, unlockAt: u, closesAt: c } : null,
  };
}
