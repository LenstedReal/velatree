// Tarayıcı bildirimleri (Web Push, RFC 8030). Firebase gerekmez: tarayıcıların kendi bildirim servislerine
// (Chrome/Android → FCM, Firefox → Mozilla, Safari → Apple, Edge → Windows) doğrudan HTTPS ile gönderilir.
// Yük uçtan uca şifrelenir (RFC 8291, aes128gcm); gönderici VAPID imzasıyla kendini tanıtır (RFC 8292).
import { createCipheriv, createECDH, createHmac, createPrivateKey, hkdfSync, randomBytes, sign, type KeyObject } from 'node:crypto';

export interface PushKeys {
  /** Tarayıcıya verilen uygulama sunucusu anahtarı (base64url, 65 bayt sıkıştırılmamış P-256 noktası). */
  publicKey: string;
  privateKey: KeyObject;
  /** VAPID iletişim adresi (mailto:…). */
  subject: string;
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushPayload {
  title: string;
  body: string;
  url: string;
  tag?: string;
  renotify?: boolean;
}

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const hmac = (key: Buffer, data: Buffer) => createHmac('sha256', key).update(data).digest();

/** VAPID anahtar çifti: verilen gizli değerden (ya da oturum sırrından) kararlı biçimde türetilir. */
export function vapidKeys(secret: string, subject: string): PushKeys {
  for (let i = 0; i < 8; i++) {
    const d = Buffer.from(hkdfSync('sha256', Buffer.from(secret), Buffer.from('vela-vapid'), Buffer.from(`v1:${i}`), 32));
    try {
      const ecdh = createECDH('prime256v1');
      ecdh.setPrivateKey(d);
      const pub = ecdh.getPublicKey(); // 0x04 || X || Y
      const privateKey = createPrivateKey({ key: { kty: 'EC', crv: 'P-256', d: b64url(d), x: b64url(pub.subarray(1, 33)), y: b64url(pub.subarray(33, 65)) }, format: 'jwk' });
      return { publicKey: b64url(pub), privateKey, subject };
    } catch {
      /* çok düşük olasılıkla geçersiz skaler: bir sonrakini dene */
    }
  }
  throw new Error('VAPID anahtarı türetilemedi');
}

/** "vapid t=<JWT>, k=<açık anahtar>" yetki başlığı (ES256, 12 saat geçerli). */
export function vapidAuthorization(keys: PushKeys, endpoint: string, nowMs: number): string {
  const header = b64url(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const claims = b64url(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(nowMs / 1000) + 12 * 3600, sub: keys.subject }));
  const signature = sign('sha256', Buffer.from(`${header}.${claims}`), { key: keys.privateKey, dsaEncoding: 'ieee-p1363' });
  return `vapid t=${header}.${claims}.${b64url(signature)}, k=${keys.publicKey}`;
}

/** RFC 8291: yükü aboneliğin anahtarlarıyla şifreler (tek kayıt, aes128gcm). */
export function encryptPayload(target: Pick<PushTarget, 'p256dh' | 'auth'>, plaintext: Buffer, salt = randomBytes(16), ephemeralPrivate?: Buffer): Buffer {
  const uaPublic = Buffer.from(target.p256dh, 'base64url');
  const authSecret = Buffer.from(target.auth, 'base64url');
  if (uaPublic.length !== 65 || uaPublic[0] !== 4 || authSecret.length < 16) throw new Error('Geçersiz bildirim aboneliği anahtarı');
  const ecdh = createECDH('prime256v1');
  if (ephemeralPrivate) ecdh.setPrivateKey(ephemeralPrivate); // yalnızca RFC test vektörü için
  const asPublic = ephemeralPrivate ? ecdh.getPublicKey() : ecdh.generateKeys();
  const shared = ecdh.computeSecret(uaPublic);
  const prkKey = hmac(authSecret, shared);
  const ikm = hmac(prkKey, Buffer.concat([Buffer.from('WebPush: info\0'), uaPublic, asPublic, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: aes128gcm\0'), Buffer.from([1])])).subarray(0, 16);
  const nonce = hmac(prk, Buffer.concat([Buffer.from('Content-Encoding: nonce\0'), Buffer.from([1])])).subarray(0, 12);
  const cipher = createCipheriv('aes-128-gcm', cek, nonce);
  const body = Buffer.concat([cipher.update(Buffer.concat([plaintext, Buffer.from([2])])), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(21);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header.writeUInt8(asPublic.length, 20);
  return Buffer.concat([header, asPublic, body]);
}

// Yalnızca bilinen tarayıcı bildirim servislerine gönderilir (sunucunun başka adreslere istek atması engellenir).
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /\.notify\.windows\.com$/];

export function isPushEndpoint(endpoint: string): boolean {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.username && !u.password && (u.port === '' || u.port === '443') && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

export type PushResult = 'ok' | 'gone' | 'retry' | 'error';

/** Tek bir aboneliğe bildirim yollar. 'gone': abonelik artık geçersiz (silinmeli). */
export async function sendPush(fetchImpl: typeof fetch, keys: PushKeys, target: PushTarget, payload: PushPayload, opts: { nowMs: number; ttlSec?: number; urgency?: 'low' | 'normal' | 'high'; topic?: string }): Promise<PushResult> {
  if (!isPushEndpoint(target.endpoint)) return 'gone';
  const body = encryptPayload(target, Buffer.from(JSON.stringify(payload)));
  const res = await fetchImpl(target.endpoint, {
    method: 'POST',
    headers: {
      TTL: String(opts.ttlSec ?? 86_400),
      Urgency: opts.urgency ?? 'normal',
      'Content-Type': 'application/octet-stream',
      'Content-Encoding': 'aes128gcm',
      Authorization: vapidAuthorization(keys, target.endpoint, opts.nowMs),
      ...(opts.topic ? { Topic: opts.topic.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) } : {}),
    },
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status >= 200 && res.status < 300) return 'ok';
  if (res.status === 404 || res.status === 410) return 'gone';
  if (res.status === 429 || res.status >= 500) return 'retry';
  return 'error';
}
