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
  outbox?: MailMessage[];
}

interface NodemailerModule {
  createTransport(options: object): { sendMail(message: object): Promise<unknown> };
}

export async function createMailer(config: AppConfig, log: Logger): Promise<Mailer> {
  if (config.mail.transport === 'smtp') {
    const nodemailer = await optionalImport<NodemailerModule>('nodemailer');
    if (!nodemailer) throw new Error('`nodemailer` paketi yüklü değil. `npm install` çalıştır.');
    const { host, port, user, pass, secure } = config.mail.smtp;
    const transport = nodemailer.createTransport({ host, port, secure, auth: user ? { user, pass } : undefined, pool: true, maxConnections: 2 });
    return {
      async send(m) {
        await transport.sendMail({ from: config.mail.from, to: m.to, subject: m.subject, html: m.html, text: m.text, headers: { 'X-Mail-Tag': m.tag } });
        log.info('mail_sent', { tag: m.tag, to: maskEmail(m.to) });
      },
    };
  }
  if (config.mail.transport === 'outbox') {
    const outbox: MailMessage[] = [];
    return {
      outbox,
      async send(m) {
        outbox.unshift(m);
        if (outbox.length > 50) outbox.length = 50;
        log.info('mail_outbox', { tag: m.tag, to: maskEmail(m.to) });
      },
    };
  }
  return {
    async send(m) {
      log.info('mail_skipped', { tag: m.tag, to: maskEmail(m.to), subject: m.subject });
    },
  };
}
