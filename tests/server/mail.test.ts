// E-posta: Render'ın ücretsiz planı SMTP'yi kapattığı için üretimde HTTPS API (Resend / Brevo) kullanılır.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { loadConfig } from '../../server/src/config/env.ts';
import { createMailer, MailSendError, parseAddress, type MailMessage } from '../../server/src/mail/mailer.ts';
import { createLogger } from '../../server/src/lib/util.ts';

const quiet = createLogger('error', {}, () => {});
const MSG: MailMessage = { to: 'elif@ornek.com', subject: 'Vela Glow Tree · E-posta adresini doğrula', html: '<p>Merhaba</p>', text: 'Merhaba', tag: 'verify_email' };
const PROD = {
  NODE_ENV: 'production',
  APP_BASE_URL: 'https://velatree.lenstedreal.xyz',
  DB_DRIVER: 'mongo',
  MONGO_URI: 'mongodb+srv://u:p@x.example.net/',
  SESSION_SECRET: randomBytes(32).toString('base64'),
  MESSAGE_ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  TRUST_PROXY: 'edge',
  EDGE_SHARED_SECRET: 'kenar-gizli-anahtar-123',
  MAIL_FROM: 'Vela Glow Tree <no-reply@lenstedreal.xyz>',
};

type Call = { url: string; init: RequestInit };
function fakeFetch(responses: Array<() => Response>) {
  const calls: Call[] = [];
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = responses.shift();
    if (!next) throw new Error('beklenmeyen istek');
    return next();
  }) as unknown as typeof fetch;
  return { impl, calls };
}
const json = (status: number, body: unknown, headers: Record<string, string> = {}) => () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

describe('e-posta yapılandırması', () => {
  test('üretimde varsayılan Resend; SMTP_HOST artık zorunlu değil', () => {
    const c = loadConfig({ ...PROD, MAIL_API_KEY: 're_test_123' });
    assert.equal(c.mail.transport, 'resend');
    assert.equal(c.mail.apiKey, 're_test_123');
  });
  test('anahtar eksikken sunucu yine açılır (site çalışır, e-posta kapalı görünür)', async () => {
    const c = loadConfig(PROD);
    const mailer = await createMailer(c, quiet, fakeFetch([]).impl);
    assert.equal(mailer.configured, false);
    await assert.rejects(mailer.send(MSG), MailSendError);
  });
  test('üretimde outbox/log kabul edilmez; smtp seçilirse SMTP_HOST gerekir', () => {
    assert.throws(() => loadConfig({ ...PROD, MAIL_TRANSPORT: 'outbox' }), /resend, brevo ya da smtp/);
    assert.throws(() => loadConfig({ ...PROD, MAIL_TRANSPORT: 'smtp' }), /SMTP_HOST/);
  });
  test('gönderen adresi ad ve e-posta olarak ayrılır', () => {
    assert.deepEqual(parseAddress('Vela Glow Tree <no-reply@lenstedreal.xyz>'), { name: 'Vela Glow Tree', email: 'no-reply@lenstedreal.xyz' });
    assert.deepEqual(parseAddress('no-reply@lenstedreal.xyz'), { email: 'no-reply@lenstedreal.xyz' });
  });
});

describe('Resend', () => {
  test('doğru uç, yetki başlığı, gövde ve tekrar-koruma anahtarı', async () => {
    const f = fakeFetch([json(200, { id: 'em_1' })]);
    const mailer = await createMailer(loadConfig({ ...PROD, MAIL_API_KEY: 're_abc' }), quiet, f.impl);
    assert.equal(mailer.configured, true);
    await mailer.send(MSG);
    assert.equal(f.calls.length, 1);
    assert.equal(f.calls[0].url, 'https://api.resend.com/emails');
    const h = f.calls[0].init.headers as Record<string, string>;
    assert.equal(h.Authorization, 'Bearer re_abc');
    assert.ok(h['Idempotency-Key']);
    const body = JSON.parse(String(f.calls[0].init.body));
    assert.equal(body.from, 'Vela Glow Tree <no-reply@lenstedreal.xyz>');
    assert.deepEqual(body.to, ['elif@ornek.com']);
    assert.equal(body.subject, MSG.subject);
    assert.equal(body.text, 'Merhaba');
    assert.deepEqual(body.tags, [{ name: 'category', value: 'verify_email' }]);
    assert.equal(body.reply_to, 'velaglowtree@gmail.com', 'yanıtlar destek kutusuna gider');
  });
  test('hız sınırında (429) bekleyip yeniden dener, aynı anahtarla', async () => {
    const f = fakeFetch([json(429, { name: 'rate_limit_exceeded', message: 'Too many requests' }, { 'retry-after': '0' }), json(200, { id: 'em_2' })]);
    const mailer = await createMailer(loadConfig({ ...PROD, MAIL_API_KEY: 're_abc' }), quiet, f.impl);
    await mailer.send(MSG);
    assert.equal(f.calls.length, 2);
    const k = (c: Call) => (c.init.headers as Record<string, string>)['Idempotency-Key'];
    assert.equal(k(f.calls[0]), k(f.calls[1]));
  });
  test('günlük kota dolunca hemen "kota" hatası verir (boşuna denemez)', async () => {
    const f = fakeFetch([json(429, { name: 'daily_quota_exceeded', message: 'You have reached your daily email sending quota.' })]);
    const mailer = await createMailer(loadConfig({ ...PROD, MAIL_API_KEY: 're_abc' }), quiet, f.impl);
    const err = await mailer.send(MSG).catch((e) => e);
    assert.ok(err instanceof MailSendError);
    assert.equal(err.quota, true);
    assert.equal(f.calls.length, 1);
  });
  test('doğrulanmamış alan adı (403) yeniden denenmez ve hata metninde alıcı adresi görünmez', async () => {
    const f = fakeFetch([json(403, { name: 'validation_error', message: 'The lenstedreal.xyz domain is not verified. elif@ornek.com' })]);
    const mailer = await createMailer(loadConfig({ ...PROD, MAIL_API_KEY: 're_abc' }), quiet, f.impl);
    const err = await mailer.send(MSG).catch((e) => e);
    assert.ok(err instanceof MailSendError);
    assert.equal(err.status, 403);
    assert.equal(err.quota, false);
    assert.ok(!err.message.includes('elif@ornek.com'));
    assert.equal(f.calls.length, 1);
  });
});

describe('Brevo', () => {
  test('doğru uç, api-key başlığı ve Brevo gövde biçimi', async () => {
    const f = fakeFetch([json(201, { messageId: '<x@brevo>' })]);
    const mailer = await createMailer(loadConfig({ ...PROD, MAIL_TRANSPORT: 'brevo', MAIL_API_KEY: 'xkeysib-abc' }), quiet, f.impl);
    await mailer.send(MSG);
    assert.equal(f.calls[0].url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal((f.calls[0].init.headers as Record<string, string>)['api-key'], 'xkeysib-abc');
    const body = JSON.parse(String(f.calls[0].init.body));
    assert.deepEqual(body.sender, { name: 'Vela Glow Tree', email: 'no-reply@lenstedreal.xyz' });
    assert.deepEqual(body.to, [{ email: 'elif@ornek.com' }]);
    assert.equal(body.htmlContent, '<p>Merhaba</p>');
    assert.equal(body.textContent, 'Merhaba');
  });
  test('sunucu hatasında (5xx) üç kez dener, sonra vazgeçer', async () => {
    const f = fakeFetch([json(502, {}), json(503, {}), json(500, { message: 'down' })]);
    const mailer = await createMailer(loadConfig({ ...PROD, MAIL_TRANSPORT: 'brevo', MAIL_API_KEY: 'xkeysib-abc' }), quiet, f.impl);
    await assert.rejects(mailer.send(MSG), MailSendError);
    assert.equal(f.calls.length, 3);
  });
});
