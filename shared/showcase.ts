// Vitrin ağacı: landing'deki canlı 3D sahne ve önceden işlenmiş kahraman görselleri aynı
// yerleşimi kullanır (yalnızca veri; istemci ve derleme betikleri paylaşır).
import { GIFTS, ORNAMENTS } from './catalog.ts';
import type { Transform } from './schemas.ts';

export interface ShowcaseItem { uid: string; catalogId: string; kind: 'ornament' | 'gift' | 'lights' | 'garland' | 'skirt'; transform: Transform; source: 'layout' | 'message'; label?: string }

const IDENT: Transform = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: 1 };
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const NAMES = ['Deniz', 'Elif', 'Can', 'Zeynep', 'Mert', 'Ada', 'Ece', 'Kerem', 'Selin', 'Aras'];

export function showcaseItems(): ShowcaseItem[] {
  const items: ShowcaseItem[] = [
    { uid: 'sc-lights', catalogId: 'lights_warm', kind: 'lights', transform: IDENT, source: 'layout' },
    { uid: 'sc-garland', catalogId: 'garland_gold', kind: 'garland', transform: IDENT, source: 'layout' },
    { uid: 'sc-skirt', catalogId: 'skirt_knit', kind: 'skirt', transform: IDENT, source: 'layout' },
  ];
  const picks = ORNAMENTS.filter((o) => o.access !== 'snowflakes').slice(0, 24);
  picks.forEach((o, i) => {
    const y = 0.48 + ((i * 0.618) % 1) * 1.55;
    const a = i * 2.39996 + 0.4;
    const r = 0.95 * (1 - y / 2.45) + 0.03;
    items.push({ uid: `sc-o${i}`, catalogId: o.id, kind: 'ornament', transform: { position: { x: r3(Math.cos(a) * r), y: r3(y), z: r3(Math.sin(a) * r) }, rotation: { x: 0, y: r3(Math.PI / 2 - a), z: 0 }, scale: 1 }, source: 'message', label: `${NAMES[i % NAMES.length]} · 24 Aralık` });
  });
  GIFTS.forEach((g, i) => {
    const a = 0.75 + i * 1.02;
    const r = 1.12 + (i % 2) * 0.28;
    items.push({ uid: `sc-g${i}`, catalogId: g.id, kind: 'gift', transform: { position: { x: r3(Math.cos(a) * r), y: 0, z: r3(Math.sin(a) * r) }, rotation: { x: 0, y: r3(-a + 0.4), z: 0 }, scale: 1 }, source: 'message', label: `${NAMES[(i + 3) % NAMES.length]} · hediye` });
  });
  return items;
}

export const SHOWCASE = { modelId: 'tree_nordic_fir', sceneId: 'aurora', topperId: 'topper_star_classic', characterStage: 2 } as const;
