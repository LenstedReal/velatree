// Sahnelerde kameranın nesnelerin (kulübe, şömine, koltuk, ev, çit, tepe…) içine girmemesi için
// her yön (yatay açı × yükseklik açısı) için en uzak güvenli mesafeyi hesaplar → shared/camera-limits.json.
// Sahne GLB'leri değişince yeniden çalıştır: node scripts/camera-limits.mjs
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseGLB, nodeWorld } from '../client/src/engine/gltf.ts';
import { multiply, mat4 } from '../client/src/engine/math.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCENES = ['aurora', 'winter_village', 'cozy_cabin', 'frozen_lake', 'candy_wonderland', 'golden_sunset'];
const COLS = 72; // 5°'lik yatay dilimler
const ROWS = 7; // alt sınırdan üst sınıra yükseklik örnekleri
const MARGIN = 0.45; // kamera ile nesne arasında bırakılan pay (m)
const SMALL = 0.9; // bundan alçak küçük nesneler (saz, şekerleme, fener) engel sayılmaz

const xf = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];

function collectTriangles(data) {
  const groups = [];
  data.nodes.forEach((n, i) => {
    if (n.mesh === null || ['rig', 'hull', 'sky'].includes(String(n.extras.role ?? ''))) return;
    const w = nodeWorld(data, i);
    const mats = n.instances ? Array.from({ length: n.instances.count }, (_, j) => multiply(mat4(), w, n.instances.matrices.subarray(j * 16, j * 16 + 16))) : [w];
    for (const m of mats) {
      const tris = [];
      const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
      for (const p of data.meshes[n.mesh].primitives) {
        const P = p.positions, I = p.indices;
        for (let k = 0; k < I.length; k += 3) {
          const a = xf(m, P[I[k] * 3], P[I[k] * 3 + 1], P[I[k] * 3 + 2]);
          const b = xf(m, P[I[k + 1] * 3], P[I[k + 1] * 3 + 1], P[I[k + 1] * 3 + 2]);
          const c = xf(m, P[I[k + 2] * 3], P[I[k + 2] * 3 + 1], P[I[k + 2] * 3 + 2]);
          tris.push(a, b, c);
          for (const v of [a, b, c]) for (let q = 0; q < 3; q++) { mn[q] = Math.min(mn[q], v[q]); mx[q] = Math.max(mx[q], v[q]); }
        }
      }
      if (mx[1] - mn[1] < SMALL && mx[1] < SMALL) continue;
      groups.push({ name: n.name, tris, mn, mx });
    }
  });
  return groups;
}

function rayBox(o, d, mn, mx) {
  let t0 = 0, t1 = Infinity;
  for (let q = 0; q < 3; q++) {
    if (Math.abs(d[q]) < 1e-9) { if (o[q] < mn[q] || o[q] > mx[q]) return false; continue; }
    let a = (mn[q] - o[q]) / d[q], b = (mx[q] - o[q]) / d[q];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}

// Möller–Trumbore, iki yüzlü
function rayTri(o, d, a, b, c) {
  const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
  const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
  if (Math.abs(det) < 1e-12) return Infinity;
  const inv = 1 / det;
  const s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * inv;
  if (u < 0 || u > 1) return Infinity;
  const qv = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
  const v = (d[0] * qv[0] + d[1] * qv[1] + d[2] * qv[2]) * inv;
  if (v < 0 || u + v > 1) return Infinity;
  const t = (e2[0] * qv[0] + e2[1] * qv[1] + e2[2] * qv[2]) * inv;
  return t > 1e-4 ? t : Infinity;
}

// Kutuya giriş mesafesi (başlangıç dışarıdaysa); tavan/duvar gibi ince geniş levhalar aralıklı (kirişli) olsa da dolu sayılır.
function boxEntry(o, d, mn, mx) {
  let t0 = 0, t1 = Infinity;
  for (let q = 0; q < 3; q++) {
    if (Math.abs(d[q]) < 1e-9) { if (o[q] < mn[q] || o[q] > mx[q]) return Infinity; continue; }
    let a = (mn[q] - o[q]) / d[q], b = (mx[q] - o[q]) / d[q];
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a); t1 = Math.min(t1, b);
    if (t0 > t1) return Infinity;
  }
  return t0 > 1e-4 ? t0 : Infinity;
}
const isSlab = (g) => { const s = [g.mx[0] - g.mn[0], g.mx[1] - g.mn[1], g.mx[2] - g.mn[2]].sort((a, b) => a - b); return s[0] < 0.8 && s[1] > 3; };

function firstHit(groups, o, d, far) {
  let best = far;
  for (const g of groups) {
    if (!rayBox(o, d, g.mn, g.mx)) continue;
    if (isSlab(g)) best = Math.min(best, boxEntry(o, d, g.mn, g.mx));
    for (let k = 0; k < g.tris.length; k += 3) {
      const t = rayTri(o, d, g.tris[k], g.tris[k + 1], g.tris[k + 2]);
      if (t < best) best = t;
    }
  }
  return best;
}

const out = {};
for (const id of SCENES) {
  const buf = await readFile(path.join(root, 'client/public/assets/models/scenes', `${id}.glb`));
  const data = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const rig = data.nodes.find((n) => n.extras.role === 'rig')?.extras.rig ?? {};
  const cam = rig.camera ?? {};
  const target = cam.target ?? [0, 1.15, 0];
  const min = Number(cam.min ?? 2.4), max = Number(cam.max ?? 7.2);
  const e0 = Number(cam.minElev ?? -4), e1 = Number(cam.maxElev ?? 40);
  const groups = collectTriangles(data);
  const d = [];
  let limited = 0;
  for (let r = 0; r < ROWS; r++) {
    const elev = ((e0 + ((e1 - e0) * r) / (ROWS - 1)) * Math.PI) / 180;
    for (let c = 0; c < COLS; c++) {
      const yaw = (c / COLS) * Math.PI * 2;
      const dir = [Math.sin(yaw) * Math.cos(elev), Math.sin(elev), Math.cos(yaw) * Math.cos(elev)];
      const hit = firstHit(groups, target, dir, max + 3);
      const safe = Math.max(1.2, Math.min(max + 2.5, hit - MARGIN));
      if (safe < max + 2.5) limited++;
      d.push(Math.round(safe * 10) / 10);
    }
  }
  out[id] = { e0, e1, rows: ROWS, cols: COLS, d };
  console.log(`${id.padEnd(17)} nesneye yaklaşan yön ${String(limited).padStart(3)}/${ROWS * COLS} · en yakın güvenli mesafe ${Math.min(...d).toFixed(1)} m (yörünge ${min}–${max} m)`);
}
await writeFile(path.join(root, 'shared/camera-limits.json'), `${JSON.stringify(out)}\n`);
console.log('✓ shared/camera-limits.json');
