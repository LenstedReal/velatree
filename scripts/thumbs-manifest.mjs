// Önceden işlenmiş görsellerin (thumbs/*.webp, hero/*.webp) içerik özetlerini yazar.
// /assets/* bir yıl "immutable" önbelleklenir; `?v=<özet>` sayesinde yeniden üretilen
// bir görsel, model değişmese bile tarayıcılarda ve kenarda hemen tazelenir.
// Kullanım: node scripts/thumbs-manifest.mjs   (engine-shots --thumbs sonunda kendiliğinden çalışır)
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pub = path.join(root, 'client/public/assets');

export async function writeThumbsManifest() {
  const out = { thumbs: {}, hero: {} };
  for (const dir of ['thumbs', 'hero']) {
    const files = (await readdir(path.join(pub, dir)).catch(() => [])).filter((f) => f.endsWith('.webp')).sort();
    for (const f of files) {
      const hash = createHash('sha256').update(await readFile(path.join(pub, dir, f))).digest('hex').slice(0, 10);
      out[dir][f.replace(/\.webp$/, '')] = hash;
    }
  }
  await writeFile(path.join(root, 'shared/thumbs-manifest.json'), `${JSON.stringify(out, null, 2)}\n`);
  return { thumbs: Object.keys(out.thumbs).length, hero: Object.keys(out.hero).length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const n = await writeThumbsManifest();
  console.log(`✓ görsel özetleri → shared/thumbs-manifest.json (${n.thumbs} küçük görsel, ${n.hero} kahraman)`);
}
