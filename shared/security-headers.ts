// HTML yanıtları için güvenlik başlıkları. Hem Express'siz Node sunucusu
// (tek servis modu) hem de Cloudflare Pages `_headers` üretimi bunu kullanır.

export interface CspOptions {
  assetsOrigin?: string;
  adsense?: boolean;
  turnstile?: boolean;
  inlineScriptHashes?: string[];
  reportOnly?: boolean;
  upgradeInsecure?: boolean;
}

const ADSENSE_SCRIPT = [
  'https://pagead2.googlesyndication.com',
  'https://*.googlesyndication.com',
  'https://*.adtrafficquality.google',
  'https://fundingchoicesmessages.google.com',
  'https://www.googletagservices.com',
];
const ADSENSE_FRAME = [
  'https://googleads.g.doubleclick.net',
  'https://tpc.googlesyndication.com',
  'https://*.googlesyndication.com',
  'https://www.google.com',
  'https://*.adtrafficquality.google',
  'https://fundingchoicesmessages.google.com',
];
const ADSENSE_CONNECT = [
  'https://pagead2.googlesyndication.com',
  'https://*.googlesyndication.com',
  'https://*.doubleclick.net',
  'https://*.adtrafficquality.google',
  'https://fundingchoicesmessages.google.com',
  'https://*.google.com',
];

export function buildCsp(o: CspOptions = {}): string {
  const script = ["'self'", ...(o.inlineScriptHashes ?? []).map((h) => `'sha256-${h}'`)];
  const frame: string[] = [];
  const connect = ["'self'"];
  const img = ["'self'", 'data:', 'blob:'];
  if (o.assetsOrigin) {
    connect.push(o.assetsOrigin);
    img.push(o.assetsOrigin);
  }
  if (o.adsense) {
    script.push(...ADSENSE_SCRIPT);
    frame.push(...ADSENSE_FRAME);
    connect.push(...ADSENSE_CONNECT);
    img.push('https:');
  }
  if (o.turnstile) {
    script.push('https://challenges.cloudflare.com');
    frame.push('https://challenges.cloudflare.com');
  }
  const directives = [
    "default-src 'self'",
    `script-src ${script.join(' ')}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    `img-src ${img.join(' ')}`,
    `connect-src ${connect.join(' ')}`,
    "media-src 'self' blob:",
    "worker-src 'self' blob:",
    `frame-src ${frame.length ? frame.join(' ') : "'none'"}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "manifest-src 'self'",
  ];
  if (o.upgradeInsecure) directives.push('upgrade-insecure-requests');
  return directives.join('; ');
}

export function htmlSecurityHeaders(o: CspOptions = {}): Record<string, string> {
  return {
    [o.reportOnly ? 'Content-Security-Policy-Report-Only' : 'Content-Security-Policy']: buildCsp(o),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), usb=(), payment=(), interest-cohort=()',
  };
}
