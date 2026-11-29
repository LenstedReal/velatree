import { randomUUID } from 'node:crypto';
import type { AppConfig } from '../config/env.ts';
import { maskEmail, optionalImport, type Logger } from '../lib/util.ts';

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  tag: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
  /** Gerçekten gönderebiliyor mu (sağlık yoklamasında gösterilir). */
  configured: boolean;
  outbox?: MailMessage[];
}

/** Sağlayıcı hatası. `quota`: günlük/aylık kota doldu — aynı gün yeniden denemek boşuna. */
export class MailSendError extends Error {
  readonly status: number;
  readonly quota: boolean;
  constructor(message: string, status: number, quota = false) {
    super(message);
    this.name = 'MailSendError';
    this.status = status;
    this.quota = quota;
  }
}

interface NodemailerModule {
  createTransport(options: object): { sendMail(message: object): Promise<unknown> };
}

// Render'ın ücretsiz planı SMTP portlarını (25/465/587) kapatır; bu yüzden üretimde e-posta HTTPS API ile gider.
// Desteklenenler: Resend ve Brevo. SMTP yalnızca ücretli sunucularda ya da kendi makinende anlamlıdır.
export async function createMailer(config: AppConfig, log: Logger, fetchImpl: typeof fetch = fetch): Promise<Mailer> {
  const { transport } = config.mail;
  if (transport === 'resend' || transport === 'brevo') {
    if (!config.mail.apiKey) {
      log.warn('mail_not_configured', { transport, hint: 'MAIL_API_KEY eksik; doğrulama ve şifre e-postaları gönderilemez.' });
      return {
        configured: false,
        async send(m) {
          throw new MailSendError(`E-posta servisi yapılandırılmadı (MAIL_API_KEY yok) · ${m.tag}`, 0);
        },
      };
    }
    const post = transport === 'resend' ? resendRequest : brevoRequest;
    const apiKey = config.mail.apiKey;
    return {
      configured: true,
      async send(m) {
        const id = await deliver(fetchImpl, post(apiKey, config.mail.from, m, config.app.supportEmail));
        log.info('mail_sent', { tag: m.tag, to: maskEmail(m.to), via: transport, id });
      },
    };
  }
  if (transport === 'smtp') {
    const nodemailer = await optionalImport<NodemailerModule>('nodemailer');
    if (!nodemailer) throw new Error('`nodemailer` paketi yüklü değil. `npm install` çalıştır.');
    const { host, port, user, pass, secure } = config.mail.smtp;
    const smtp = nodemailer.createTransport({ host, port, secure, auth: user ? { user, pass } : undefined, pool: true, maxConnections: 2, connectionTimeout: 10_000 });
    return {
      configured: true,
      async send(m) {
        await smtp.sendMail({ from: config.mail.from, to: m.to, replyTo: config.app.supportEmail, subject: m.subject, html: m.html, text: m.text, headers: { 'X-Mail-Tag': m.tag } });
        log.info('mail_sent', { tag: m.tag, to: maskEmail(m.to), via: 'smtp' });
      },
    };
  }
  if (transport === 'outbox') {
    const outbox: MailMessage[] = [];
    return {
      configured: true,
      outbox,
      async send(m) {
        outbox.unshift(m);
        if (outbox.length > 50) outbox.length = 50;
        log.info('mail_outbox', { tag: m.tag, to: maskEmail(m.to) });
      },
    };
  }
  return {
    configured: false,
    async send(m) {
      log.info('mail_skipped', { tag: m.tag, to: maskEmail(m.to), subject: m.subject });
    },
  };
}

interface ApiRequest {
  url: string;
  headers: Record<string, string>;
  body: unknown;
}

/** "Vela Glow Tree <no-reply@alan.xyz>" → { name, email } */
export function parseAddress(from: string): { name?: string; email: string } {
  const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(from);
  if (!m) return { email: from.trim() };
  const name = m[1].trim();
  return name ? { name, email: m[2].trim() } : { email: m[2].trim() };
}

const safeTag = (tag: string) => tag.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'mail';

export function resendRequest(apiKey: string, from: string, m: MailMessage, replyTo?: string): ApiRequest {
  return {
    url: 'https://api.resend.com/emails',
    // Idempotency-Key: zaman aşımından sonra yeniden denense bile aynı e-posta iki kez gitmez.
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', 'User-Agent': 'velatree-api', 'Idempotency-Key': randomUUID() },
    body: { from, to: [m.to], ...(replyTo ? { reply_to: replyTo } : {}), subject: m.subject, html: m.html, text: m.text, headers: { 'X-Mail-Tag': m.tag }, tags: [{ name: 'category', value: safeTag(m.tag) }] },
  };
}

export function brevoRequest(apiKey: string, from: string, m: MailMessage, replyTo?: string): ApiRequest {
  return {
    url: 'https://api.brevo.com/v3/smtp/email',
    headers: { 'api-key': apiKey, 'Content-Type': 'application/json', Accept: 'application/json', 'User-Agent': 'velatree-api' },
    body: { sender: parseAddress(from), to: [{ email: m.to }], ...(replyTo ? { replyTo: { email: replyTo } } : {}), subject: m.subject, htmlContent: m.html, textContent: m.text, headers: { 'X-Mail-Tag': m.tag }, tags: [safeTag(m.tag)] },
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const QUOTA = /quota|sending limit|daily limit|monthly limit|credits/i;
const hideEmails = (s: string) => s.replace(/[^\s@<>"'`,;:]+@[^\s@<>"'`,;:]+/g, '***');

/** İsteği gönderir; ağ hatası, 5xx ve hız sınırında (429) kısa beklemeyle en fazla 3 kez dener. */
async function deliver(fetchImpl: typeof fetch, req: ApiRequest): Promise<string | undefined> {
  const init = { method: 'POST', headers: req.headers, body: JSON.stringify(req.body) };
  let last: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    let wait = 400 * attempt;
    try {
      const res = await fetchImpl(req.url, { ...init, signal: AbortSignal.timeout(10_000) });
      const text = await res.text().catch(() => '');
      let data: Record<string, unknown> = {};
      try { data = text ? JSON.parse(text) : {}; } catch { /* düz metin hata */ }
      if (res.ok) return (data.id ?? data.messageId) as string | undefined;
      const detail = hideEmails(String(data.message ?? data.name ?? data.code ?? text ?? '')).slice(0, 300);
      if (res.status === 402 || QUOTA.test(`${data.name ?? ''} ${data.code ?? ''} ${detail}`)) throw new MailSendError(`E-posta kotası doldu: ${detail}`, res.status, true);
      if (res.status !== 429 && res.status < 500) throw new MailSendError(`E-posta reddedildi (${res.status}): ${detail}`, res.status);
      last = new MailSendError(`E-posta servisi şu an yanıt vermiyor (${res.status}): ${detail}`, res.status);
      const after = Number(res.headers.get('retry-after'));
      if (res.status === 429) wait = Math.min(5_000, Number.isFinite(after) && after > 0 ? after * 1000 : 700 * attempt);
    } catch (err) {
      if (err instanceof MailSendError) throw err;
      last = err; // ağ hatası ya da 10 sn zaman aşımı
    }
    if (attempt < 3) await sleep(wait);
  }
  throw last instanceof Error ? last : new MailSendError('E-posta gönderilemedi', 0);
}
