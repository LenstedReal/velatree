import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';

// ── Kimlik ve belirteçler ───────────────────────────────────────────
const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export const newId = (): string => randomUUID();

export function newSlug(length = 10): string {
  let out = '';
  for (let i = 0; i < length; i++) out += B62[randomInt(62)];
  return out;
}

export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');
export const sha256 = (value: string): string => createHash('sha256').update(value).digest('hex');
export const hmac = (secret: string, value: string): string => createHmac('sha256', secret).update(value).digest('base64url');

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function anonymizeIp(ip: string): string {
  if (ip.includes('.')) return ip.split('.').slice(0, 3).concat('0').join('.');
  return ip.split(':').slice(0, 3).join(':') + '::';
}

export function maskEmail(email: string): string {
  const [local = '', domain = ''] = email.split('@');
  return `${local.slice(0, 2)}***@${domain}`;
}

// ── Saat (testlerde sahte saat enjekte edilir) ─────────────────────
export interface Clock {
  now(): number;
  date(): Date;
}

export const systemClock: Clock = { now: () => Date.now(), date: () => new Date() };

export interface FixedClock extends Clock {
  advance(ms: number): void;
  set(ms: number): void;
}

export function fixedClock(start: number): FixedClock {
  let t = start;
  return {
    now: () => t,
    date: () => new Date(t),
    advance: (ms: number) => {
      t += ms;
    },
    set: (ms: number) => {
      t = ms;
    },
  };
}

// ── Mesaj içeriği için AES-256-GCM mühürleme ───────────────────────
export interface Sealer {
  seal(plain: string, aad: string): string;
  open(sealed: string, aad: string): string;
}

export function createSealer(keys: Record<string, string>, activeKeyId: string): Sealer {
  const decoded = new Map<string, Buffer>();
  for (const [id, b64] of Object.entries(keys)) {
    const key = Buffer.from(b64, 'base64');
    if (key.length !== 32) throw new Error(`Şifreleme anahtarı "${id}" 32 bayt (base64) olmalı.`);
    decoded.set(id, key);
  }
  const active = decoded.get(activeKeyId);
  if (!active) throw new Error('Etkin şifreleme anahtarı bulunamadı.');
  return {
    seal(plain, aad) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', active, iv);
      cipher.setAAD(Buffer.from(aad));
      const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return ['v1', activeKeyId, iv.toString('base64url'), ct.toString('base64url'), cipher.getAuthTag().toString('base64url')].join('.');
    },
    open(sealed, aad) {
      const [version, keyId, iv, ct, tag] = sealed.split('.');
      if (version !== 'v1' || !keyId || !iv || !ct || !tag) throw new Error('Bilinmeyen mühür biçimi.');
      const key = decoded.get(keyId);
      if (!key) throw new Error(`Anahtar bulunamadı: ${keyId}`);
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
      decipher.setAAD(Buffer.from(aad));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(ct, 'base64url')), decipher.final()]).toString('utf8');
    },
  };
}

// ── İsteğe bağlı paketler (argon2, mongodb, nodemailer) ─────────────
export async function optionalImport<T = unknown>(name: string): Promise<T | null> {
  try {
    return (await import(name)) as T;
  } catch {
    return null;
  }
}

// ── Günlük (JSON satırları, gizli alanlar maskelenir) ──────────────
type Level = 'debug' | 'info' | 'warn' | 'error';
const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const SECRET_KEY = /pass(word)?|secret|token|cookie|authorization|content|^sid$|apikey/i;

function redact(value: unknown, depth = 0): unknown {
  if (value instanceof Error) return { name: value.name, message: value.message, stack: value.stack?.split('\n').slice(0, 6).join('\n') };
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((v) => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[k] = SECRET_KEY.test(k) ? '[gizli]' : redact(v, depth + 1);
  return out;
}

export interface Logger {
  debug(msg: string, data?: Record<string, unknown>): void;
  info(msg: string, data?: Record<string, unknown>): void;
  warn(msg: string, data?: Record<string, unknown>): void;
  error(msg: string, data?: Record<string, unknown>): void;
  child(bindings: Record<string, unknown>): Logger;
}

export function createLogger(level: Level = 'info', bindings: Record<string, unknown> = {}, sink: (line: string) => void = (l) => process.stdout.write(l + '\n')): Logger {
  const min = ORDER[level];
  const write = (lvl: Level, msg: string, data?: Record<string, unknown>) => {
    if (ORDER[lvl] < min) return;
    sink(JSON.stringify({ t: new Date().toISOString(), level: lvl, msg, ...bindings, ...((data ? redact(data) : {}) as object) }));
  };
  return {
    debug: (m, d) => write('debug', m, d),
    info: (m, d) => write('info', m, d),
    warn: (m, d) => write('warn', m, d),
    error: (m, d) => write('error', m, d),
    child: (b) => createLogger(level, { ...bindings, ...b }, sink),
  };
}
