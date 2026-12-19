import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { SeasonRules } from '../../../shared/season.ts';

const flag = (fallback: boolean) =>
  z
    .enum(['true', 'false', '1', '0', ''])
    .optional()
    .transform((v) => (v === undefined || v === '' ? fallback : v === 'true' || v === '1'));
const optional = z
  .string()
  .optional()
  .transform((v) => (v && v.trim() ? v.trim() : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
  APP_NAME: z.string().trim().min(1).default('Vela Glow Tree'),
  APP_BASE_URL: z.string().url().default('http://localhost:3000'),
  // Eski adresler (virgülle): bu kökenlerden gelen istekler de kabul edilir (adres taşımasında açık kalan sekmeler için).
  EXTRA_ORIGINS: optional,
  SUPPORT_EMAIL: z.string().email().default('velaglowtree@gmail.com'),
  DB_DRIVER: z.enum(['mongo', 'memory']).optional(),
  MONGO_URI: optional,
  MONGO_DB_NAME: z.string().default('velatree'),
  SESSION_SECRET: optional,
  MESSAGE_ENCRYPTION_KEY: optional,
  MESSAGE_ENCRYPTION_KEY_ID: z.string().regex(/^[a-z0-9]{1,8}$/).default('k1'),
  MESSAGE_ENCRYPTION_PREVIOUS_KEYS: optional,
  PASSWORD_HASHER: z.enum(['argon2id', 'scrypt']).optional(),
  MAIL_TRANSPORT: z.enum(['resend', 'brevo', 'smtp', 'outbox', 'log']).optional(),
  MAIL_API_KEY: optional,
  MAIL_FROM: optional,
  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().optional(),
  SMTP_USER: optional,
  SMTP_PASS: optional,
  SMTP_SECURE: flag(false),
  TRUST_PROXY: z.enum(['none', 'render', 'edge']).default('none'),
  EDGE_SHARED_SECRET: optional,
  SERVE_CLIENT: flag(false),
  CLIENT_DIST_DIR: z.string().default('dist/client'),
  ASSETS_BASE_URL: z.string().default('/assets'),
  SEASON_OPEN_MONTH_DAY: z.string().regex(/^\d{2}-\d{2}$/).default('11-24'),
  SEASON_CLOSE_MONTH_DAY: z.string().regex(/^\d{2}-\d{2}$/).default('01-31'),
  SEASON_UTC_OFFSET_MINUTES: z.coerce.number().int().min(-720).max(840).default(180),
  SEASON_OVERRIDE_OPENS_AT: optional,
  SEASON_OVERRIDE_UNLOCK_AT: optional,
  SEASON_OVERRIDE_CLOSES_AT: optional,
  CRON_SECRET: optional,
  DODO_PAYMENTS_API_KEY: optional,
  DODO_PAYMENTS_WEBHOOK_KEY: optional,
  DODO_PAYMENTS_ENVIRONMENT: z.enum(['test_mode', 'live_mode']).default('test_mode'),
  DODO_API_BASE_URL: optional,
  DODO_PRODUCT_MAP: optional,
  // Test modunda ödeme yalnızca bu e-postalara (ve yöneticilere) açıktır: test kartıyla bedava Premium alınamasın
  BILLING_TEST_EMAILS: optional,
  TURNSTILE_SECRET_KEY: optional,
  VAPID_PRIVATE_KEY: optional, // isteğe bağlı; yoksa bildirim anahtarı SESSION_SECRET'tan türetilir
  GOOGLE_CLIENT_ID: optional,
  GOOGLE_CLIENT_SECRET: optional,
});

export type MailTransport = 'resend' | 'brevo' | 'smtp' | 'outbox' | 'log';

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  isProd: boolean;
  port: number;
  host: string;
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  app: { name: string; baseUrl: string; origin: string; extraOrigins: string[]; supportEmail: string };
  db: { driver: 'mongo' | 'memory'; uri?: string; name: string };
  secrets: { session: string; messageKeyId: string; messageKeys: Record<string, string> };
  password: { hasher: 'argon2id' | 'scrypt' };
  mail: { transport: MailTransport; from: string; apiKey?: string; smtp: { host?: string; port: number; user?: string; pass?: string; secure: boolean } };
  proxy: { mode: 'none' | 'render' | 'edge'; edgeSecret?: string };
  client: { serve: boolean; distDir: string };
  assetsBaseUrl: string;
  season: { rules: SeasonRules; timezone: string };
  internal: { cronSecret?: string };
  billing: { enabled: boolean; apiKey?: string; webhookKey?: string; environment: 'test_mode' | 'live_mode'; apiBaseUrl: string; products: Record<string, string>; testers: string[]; testersOnly: boolean };
  turnstile: { secret?: string };
  google: { enabled: boolean; clientId?: string; clientSecret?: string };
  push: { secret: string; subject: string };
  cookie: { name: string; secure: boolean };
  session: { idleMs: number; absoluteMs: number; touchEveryMs: number };
}

const DAY = 24 * 60 * 60 * 1000;

function parseDate(name: string, value: string): Date {
  const ms = Date.parse(value);
  if (Number.isNaN(ms)) throw new Error(`${name} geçerli bir ISO tarih değil: ${value}`);
  return new Date(ms);
}

export function loadConfig(source: Record<string, string | undefined> = process.env): AppConfig {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Geçersiz ortam değişkenleri → ${issues}`);
  }
  const env = parsed.data;
  const isProd = env.NODE_ENV === 'production';
  const driver = env.DB_DRIVER ?? (env.MONGO_URI ? 'mongo' : 'memory');
  // Üretimde varsayılan Resend (HTTPS API): Render'ın ücretsiz planı SMTP portlarını kapatır.
  const mailTransport: MailTransport = env.MAIL_TRANSPORT ?? (isProd ? (env.SMTP_HOST ? 'smtp' : 'resend') : 'outbox');
  const problems: string[] = [];
  if (isProd) {
    if (driver !== 'mongo' || !env.MONGO_URI) problems.push('Production ortamında DB_DRIVER=mongo ve MONGO_URI zorunlu.');
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32) problems.push('SESSION_SECRET en az 32 karakter olmalı.');
    if (!env.MESSAGE_ENCRYPTION_KEY) problems.push('MESSAGE_ENCRYPTION_KEY zorunlu.');
    if (mailTransport === 'outbox' || mailTransport === 'log') problems.push('Production ortamında MAIL_TRANSPORT resend, brevo ya da smtp olmalı.');
    if (mailTransport === 'smtp' && !env.SMTP_HOST) problems.push('MAIL_TRANSPORT=smtp için SMTP_HOST zorunlu.');
    // MAIL_API_KEY eksikse sunucu yine açılır (site çalışır), e-postalar gönderilmez; günlükte ve /health/ready'de görünür.
    if (!env.APP_BASE_URL.startsWith('https://')) problems.push('APP_BASE_URL https ile başlamalı.');
    if (env.TRUST_PROXY === 'edge' && !env.EDGE_SHARED_SECRET) problems.push('TRUST_PROXY=edge için EDGE_SHARED_SECRET zorunlu.');
  }
  if (driver === 'mongo' && !env.MONGO_URI) problems.push('DB_DRIVER=mongo için MONGO_URI gerekli.');
  if (problems.length) throw new Error(problems.join(' '));

  const messageKeys: Record<string, string> = {};
  messageKeys[env.MESSAGE_ENCRYPTION_KEY_ID] = env.MESSAGE_ENCRYPTION_KEY ?? randomBytes(32).toString('base64');
  for (const pair of (env.MESSAGE_ENCRYPTION_PREVIOUS_KEYS ?? '').split(',').filter(Boolean)) {
    const [id, key] = pair.split(':');
    if (id && key) messageKeys[id.trim()] = key.trim();
  }

  let products: Record<string, string> = {};
  if (env.DODO_PRODUCT_MAP) {
    try {
      products = z.record(z.string().min(1)).parse(JSON.parse(env.DODO_PRODUCT_MAP));
    } catch {
      throw new Error('DODO_PRODUCT_MAP geçerli bir JSON nesnesi olmalı (sku → Dodo ürün kimliği).');
    }
  }

  const baseUrl = env.APP_BASE_URL.replace(/\/+$/, '');
  const sessionSecret = env.SESSION_SECRET ?? randomBytes(32).toString('base64url');
  return {
    env: env.NODE_ENV,
    isProd,
    port: env.PORT,
    host: env.HOST,
    logLevel: env.LOG_LEVEL,
    app: { name: env.APP_NAME, baseUrl, origin: new URL(baseUrl).origin, extraOrigins: (env.EXTRA_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => new URL(s).origin), supportEmail: env.SUPPORT_EMAIL },
    db: { driver, uri: env.MONGO_URI, name: env.MONGO_DB_NAME },
    secrets: { session: sessionSecret, messageKeyId: env.MESSAGE_ENCRYPTION_KEY_ID, messageKeys },
    password: { hasher: env.PASSWORD_HASHER ?? (isProd ? 'argon2id' : 'scrypt') },
    mail: {
      transport: mailTransport,
      from: env.MAIL_FROM ?? `${env.APP_NAME} <no-reply@${new URL(baseUrl).hostname}>`,
      apiKey: env.MAIL_API_KEY,
      smtp: { host: env.SMTP_HOST, port: env.SMTP_PORT ?? 587, user: env.SMTP_USER, pass: env.SMTP_PASS, secure: env.SMTP_SECURE },
    },
    proxy: { mode: env.TRUST_PROXY, edgeSecret: env.EDGE_SHARED_SECRET },
    client: { serve: env.SERVE_CLIENT, distDir: env.CLIENT_DIST_DIR },
    assetsBaseUrl: env.ASSETS_BASE_URL.replace(/\/+$/, ''),
    season: {
      timezone: 'Europe/Istanbul',
      rules: {
        utcOffsetMinutes: env.SEASON_UTC_OFFSET_MINUTES,
        openMonth: Number(env.SEASON_OPEN_MONTH_DAY.slice(0, 2)),
        openDay: Number(env.SEASON_OPEN_MONTH_DAY.slice(3)),
        closeMonth: Number(env.SEASON_CLOSE_MONTH_DAY.slice(0, 2)),
        closeDay: Number(env.SEASON_CLOSE_MONTH_DAY.slice(3)),
        override:
          env.SEASON_OVERRIDE_OPENS_AT && env.SEASON_OVERRIDE_UNLOCK_AT && env.SEASON_OVERRIDE_CLOSES_AT
            ? {
                id: `ozel-${parseDate('SEASON_OVERRIDE_OPENS_AT', env.SEASON_OVERRIDE_OPENS_AT).getUTCFullYear()}`,
                opensAt: parseDate('SEASON_OVERRIDE_OPENS_AT', env.SEASON_OVERRIDE_OPENS_AT).getTime(),
                unlockAt: parseDate('SEASON_OVERRIDE_UNLOCK_AT', env.SEASON_OVERRIDE_UNLOCK_AT).getTime(),
                closesAt: parseDate('SEASON_OVERRIDE_CLOSES_AT', env.SEASON_OVERRIDE_CLOSES_AT).getTime(),
              }
            : null,
      },
    },
    internal: { cronSecret: env.CRON_SECRET },
    billing: {
      enabled: Boolean(env.DODO_PAYMENTS_API_KEY),
      apiKey: env.DODO_PAYMENTS_API_KEY,
      webhookKey: env.DODO_PAYMENTS_WEBHOOK_KEY,
      environment: env.DODO_PAYMENTS_ENVIRONMENT,
      apiBaseUrl: (env.DODO_API_BASE_URL ?? (env.DODO_PAYMENTS_ENVIRONMENT === 'live_mode' ? 'https://live.dodopayments.com' : 'https://test.dodopayments.com')).replace(/\/+$/, ''),
      products,
      // BILLING_TEST_EMAILS verildiyse (test ya da canlı) ödeme yalnızca bu hesaplara ve yöneticilere açık: canlıya geçince
      // önce sahibi gerçek kartla dener, sonra değişken silinip herkese açılır. Üretimde test anahtarı varken değişken
      // hiç yoksa yalnızca yöneticiler öder (test kartıyla bedava Premium alınamasın).
      testers: (env.BILLING_TEST_EMAILS ?? '').split(',').map((e) => e.trim().toLowerCase()).filter(Boolean),
      testersOnly: env.BILLING_TEST_EMAILS !== undefined || (env.DODO_PAYMENTS_ENVIRONMENT !== 'live_mode' && isProd),
    },
    turnstile: { secret: env.TURNSTILE_SECRET_KEY },
    google: { enabled: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET), clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET },
    push: { secret: env.VAPID_PRIVATE_KEY ?? `${sessionSecret}:push`, subject: `mailto:${env.SUPPORT_EMAIL}` },
    cookie: { name: isProd ? '__Host-vgt_sid' : 'vgt_sid', secure: isProd },
    session: { idleMs: 7 * DAY, absoluteMs: 30 * DAY, touchEveryMs: 5 * 60 * 1000 },
  };
}
