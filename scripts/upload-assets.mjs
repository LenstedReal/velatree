// 3D varlıkları Oracle Object Storage'a yükler (S3 uyumlu API, AWS SigV4 imzası; ek paket yok).
// Değişmeyen dosyalar MD5/ETag karşılaştırmasıyla atlanır. Kova özel kalır; okuma Cloudflare
// Worker'ın kullandığı salt-okunur PAR bağlantısıyla yapılır.
//
// Gerekli ortam değişkenleri (Oracle Cloud → Profil → Customer Secret Keys):
//   OCI_NAMESPACE        Object Storage ad alanı (Tenancy ayrıntılarında)
//   OCI_REGION           ör. eu-frankfurt-1
//   OCI_BUCKET           ör. velatree-assets
//   OCI_ACCESS_KEY_ID    Customer Secret Key "Access Key"
//   OCI_SECRET_ACCESS_KEY Customer Secret Key "Secret" (yalnızca oluştururken bir kez görünür)
// Kullanım: node scripts/upload-assets.mjs [--dry-run] [--force]
import { createHash, createHmac } from 'node:crypto';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'client/public/assets');
const env = process.env;
const dry = process.argv.includes('--dry-run');
const force = process.argv.includes('--force');
const need = ['OCI_NAMESPACE', 'OCI_REGION', 'OCI_BUCKET', 'OCI_ACCESS_KEY_ID', 'OCI_SECRET_ACCESS_KEY'];
const missing = need.filter((k) => !env[k]);
if (missing.length && !dry) {
  console.error(`✖ Eksik ortam değişkenleri: ${missing.join(', ')}`);
  process.exit(1);
}
const host = `${env.OCI_NAMESPACE}.compat.objectstorage.${env.OCI_REGION}.oraclecloud.com`;
const TYPES = { '.glb': 'model/gltf-binary', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };

const sha256 = (d) => createHash('sha256').update(d).digest('hex');
const hmac = (k, d) => createHmac('sha256', k).update(d).digest();

function sign(method, key, payloadHash, extraHeaders = {}) {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const day = amzDate.slice(0, 8);
  const canonicalUri = `/${env.OCI_BUCKET}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const headers = { host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate, ...extraHeaders };
  const names = Object.keys(headers).map((h) => h.toLowerCase()).sort();
  const canonicalHeaders = names.map((h) => `${h}:${String(headers[h]).trim()}\n`).join('');
  const signedHeaders = names.join(';');
  const canonical = [method, canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const scope = `${day}/${env.OCI_REGION}/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n');
  const kDate = hmac(`AWS4${env.OCI_SECRET_ACCESS_KEY}`, day);
  const kSigning = hmac(hmac(hmac(kDate, env.OCI_REGION), 's3'), 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(toSign).digest('hex');
  return {
    url: `https://${host}${canonicalUri}`,
    headers: { ...headers, Authorization: `AWS4-HMAC-SHA256 Credential=${env.OCI_ACCESS_KEY_ID}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` },
  };
}

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(p)));
    else if (TYPES[path.extname(e.name)]) out.push(p);
  }
  return out;
}

const files = await walk(src);
let uploaded = 0, skipped = 0, bytes = 0;
const queue = [...files];
async function worker() {
  while (queue.length) {
    const file = queue.shift();
    const key = path.relative(src, file).split(path.sep).join('/');
    const body = await readFile(file);
    const md5 = createHash('md5').update(body).digest('hex');
    if (dry) { console.log(`  ~ ${key} (${(body.length / 1024).toFixed(0)} KB)`); continue; }
    if (!force) {
      const h = sign('HEAD', key, sha256(''));
      const res = await fetch(h.url, { method: 'HEAD', headers: h.headers });
      if (res.ok && (res.headers.get('etag') ?? '').replaceAll('"', '') === md5) { skipped++; continue; }
    }
    const type = TYPES[path.extname(file)];
    const s = sign('PUT', key, sha256(body), { 'content-type': type, 'cache-control': 'public, max-age=31536000, immutable' });
    const res = await fetch(s.url, { method: 'PUT', headers: s.headers, body });
    if (!res.ok) throw new Error(`${key}: ${res.status} ${(await res.text()).slice(0, 200)}`);
    uploaded++; bytes += body.length;
    process.stdout.write('.');
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
const total = (await Promise.all(files.map((f) => stat(f)))).reduce((a, s) => a + s.size, 0);
console.log(`\n✓ ${files.length} dosya (${(total / 1048576).toFixed(1)} MB) · yüklenen ${uploaded} (${(bytes / 1048576).toFixed(1)} MB) · değişmeyen ${skipped}${dry ? ' · kuru çalışma' : ''}`);
