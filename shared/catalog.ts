// Tek katalog kaynağı: istemci ve sunucu aynı dosyayı kullanır.
// Fiyatlar görüntüleme içindir; gerçek tahsilat Dodo Payments ürün fiyatından yapılır.

export type Access = 'free' | 'deluxe' | 'purchasable' | 'snowflakes';
export type ItemKind = 'tree' | 'scene' | 'topper' | 'ornament' | 'gift' | 'skirt' | 'lights' | 'garland';
export type Particle = 'snow' | 'heavy_snow' | 'stars' | 'aurora' | 'fog' | 'bokeh' | 'smoke' | 'embers' | 'sparkles' | 'streaks';

export interface CatalogItem {
  id: string;
  kind: ItemKind;
  name: string;
  description: string;
  access: Access;
  sku?: string;
  priceCents?: number;
  snowflakeCost?: number;
  model?: string;
  palette: string[];
}

export interface SceneTheme {
  sky: [string, string, string];
  glow: string;
  lights: string[];
  particles: Particle[];
  fog: number;
  exposure: number;
  mood: string;
}

export interface SceneItem extends CatalogItem {
  kind: 'scene';
  theme: SceneTheme;
}

export interface Plan {
  id: 'deluxe_monthly' | 'deluxe_season';
  name: string;
  interval: 'month' | 'year';
  priceCents: number;
  badge?: string;
  perks: string[];
}

const model = (folder: string, id: string) => `models/${folder}/${id}.glb`;

function item(kind: ItemKind, folder: string, id: string, name: string, description: string, access: Access, palette: string[], priceCents?: number): CatalogItem {
  return {
    id,
    kind,
    name,
    description,
    access,
    palette,
    model: model(folder, id),
    ...(access === 'purchasable' ? { sku: `item_${id}`, priceCents: priceCents ?? 149 } : {}),
    ...(access === 'snowflakes' ? { sku: `snow_${id}`, snowflakeCost: priceCents ?? 40 } : {}),
  };
}

export const TREES: CatalogItem[] = [
  item('tree', 'trees', 'tree_nordic_fir', 'İskandinav Köknarı', 'Sık dallı, koyu yeşil, zamansız bir silüet.', 'free', ['#1d4d35', '#2e7a50', '#9fd1ad']),
  item('tree', 'trees', 'tree_snow_spruce', 'Karlı Ladin', 'Dallarında taze kar; soğuk, parlak ve sakin.', 'free', ['#244f44', '#3f7d6a', '#f2f7ff']),
  item('tree', 'trees', 'tree_silver_pine', 'Gümüş Çam', 'Mavi-gümüş iğneler, ince ve zarif dallar.', 'free', ['#35585e', '#6f969b', '#d7e7ea']),
  item('tree', 'trees', 'tree_aurora_crystal', 'Aurora Kristali', 'Işığı içinde taşıyan buz camından dallar.', 'purchasable', ['#1c4b63', '#55e7ff', '#a78bfa'], 299),
  item('tree', 'trees', 'tree_golden_heirloom', 'Altın Miras', 'Altın varak dokunuşlu, nesilden nesile bir ağaç.', 'deluxe', ['#3b3a1f', '#c8902c', '#f6c661']),
];

function scene(id: string, name: string, access: Access, theme: SceneTheme): SceneItem {
  return { id, kind: 'scene', name, description: theme.mood, access, palette: theme.lights, theme, model: model('scenes', id) };
}

export const SCENES: SceneItem[] = [
  scene('aurora', 'Aurora', 'free', { sky: ['#020617', '#0b1d3a', '#0f3a46'], glow: '#5cf2b0', lights: ['#7ff5d0', '#55e7ff', '#a78bfa', '#f2f7ff'], particles: ['stars', 'aurora', 'snow', 'streaks'], fog: 0.1, exposure: 1, mood: 'Kutup ışıkları altında sessiz, yıldızlı bir gece.' }),
  scene('winter_village', 'Kış Köyü', 'free', { sky: ['#05070f', '#141a2e', '#2b2238'], glow: '#ffb86b', lights: ['#ffcf7a', '#ff9b54', '#ffe7b8', '#ff6b6b'], particles: ['snow', 'smoke', 'bokeh'], fog: 0.18, exposure: 1.05, mood: 'Pencerelerde sıcak ışık, bacalarda ince duman.' }),
  scene('cozy_cabin', 'Kulübe', 'free', { sky: ['#0a0605', '#1d120b', '#3a2214'], glow: '#ff9a4d', lights: ['#ffb347', '#ff7a45', '#ffd9a0', '#e0475e'], particles: ['embers', 'bokeh', 'snow'], fog: 0.08, exposure: 1.1, mood: 'Şömine çıtırtısı, ahşap kokusu ve mum ışığı.' }),
  scene('frozen_lake', 'Donmuş Göl', 'free', { sky: ['#03070d', '#0c1b2b', '#1a3346'], glow: '#9bd8ff', lights: ['#cfe9ff', '#8fd3ff', '#ffffff', '#b7c7ff'], particles: ['fog', 'snow', 'stars'], fog: 0.26, exposure: 0.95, mood: 'Buzda yansıyan yıldızlar ve göl üstünde ince sis.' }),
  scene('candy_wonderland', 'Şeker Diyarı', 'deluxe', { sky: ['#12061a', '#2b0f35', '#4a1a4f'], glow: '#ff8fd0', lights: ['#ff8fd0', '#8ff0d4', '#fff19a', '#b9a4ff'], particles: ['sparkles', 'bokeh', 'snow'], fog: 0.06, exposure: 1.1, mood: 'Pastel ışıklar, şekerden süsler ve tatlı bir neşe.' }),
  scene('golden_sunset', 'Altın Saat', 'deluxe', { sky: ['#120806', '#3a1a10', '#7a3a1c'], glow: '#ffc861', lights: ['#ffd36b', '#ffb04d', '#ffe9b0', '#ff8a5c'], particles: ['sparkles', 'bokeh', 'streaks'], fog: 0.1, exposure: 1.15, mood: 'Karın üstünde batan güneşin son altın ışığı.' }),
];

export const TOPPERS: CatalogItem[] = [
  item('topper', 'toppers', 'topper_star_classic', 'Klasik Yıldız', 'Beş köşeli, sıcak altın ışıklı yıldız.', 'free', ['#f6c661', '#ffe7a3']),
  item('topper', 'toppers', 'topper_star_north', 'Kuzey Yıldızı', 'Sekiz ışınlı, buz gibi parlak bir pusula yıldızı.', 'free', ['#dff3ff', '#9bd8ff']),
  item('topper', 'toppers', 'topper_snowflake', 'Kar Tanesi', 'Altı kollu, ince oymalı gümüş kar tanesi.', 'free', ['#e8f1ff', '#b8c9e8']),
  item('topper', 'toppers', 'topper_bow_velvet', 'Kadife Fiyonk', 'Derin kırmızı kadife, altın kenarlı fiyonk.', 'free', ['#a3122b', '#f6c661']),
  item('topper', 'toppers', 'topper_finial_glass', 'Cam Tepelik', 'El üflemesi cam görünümlü klasik tepelik.', 'purchasable', ['#7fd6ff', '#f2f7ff'], 149),
  item('topper', 'toppers', 'topper_halo', 'Işık Halesi', 'Ağacın tepesinde süzülen ince bir ışık halkası.', 'purchasable', ['#fff4d6', '#f6c661'], 149),
  item('topper', 'toppers', 'topper_crown_gold', 'Altın Taç', 'Mücevher taşlı, ağır altın bir taç.', 'deluxe', ['#f6c661', '#e0475e', '#55e7ff']),
  item('topper', 'toppers', 'topper_comet', 'Kuyruklu Yıldız', 'Arkasında ışık izi bırakan bir kuyruklu yıldız.', 'deluxe', ['#ffe9b0', '#55e7ff']),
  item('topper', 'toppers', 'topper_star_frost', 'Ayaz Yıldızı', 'Kar taneleriyle kazanılan, kırağı kaplı yıldız.', 'snowflakes', ['#f2fbff', '#9bd8ff'], 80),
];

export const ORNAMENTS: CatalogItem[] = [
  item('ornament', 'ornaments', 'orn_bauble_ruby', 'Yakut Top', 'Derin kırmızı, ayna parlaklığında cam top.', 'free', ['#c8102e', '#ff5a6e']),
  item('ornament', 'ornaments', 'orn_bauble_sapphire', 'Safir Top', 'Gece mavisi, metalik parıltılı cam top.', 'free', ['#1f4fbf', '#6f9bff']),
  item('ornament', 'ornaments', 'orn_bauble_emerald', 'Zümrüt Top', 'Çam yeşili, derin ve parlak cam top.', 'free', ['#0f6b45', '#4fd39a']),
  item('ornament', 'ornaments', 'orn_bauble_gold', 'Altın Top', 'Saf altın tonunda, fırçalanmış metal top.', 'free', ['#c8902c', '#f6c661']),
  item('ornament', 'ornaments', 'orn_bauble_pearl', 'İnci Top', 'Sedef yansımalı, yumuşak inci beyazı.', 'free', ['#f3ece0', '#fffaf0']),
  item('ornament', 'ornaments', 'orn_bauble_frost', 'Buzlu Cam', 'Kumlanmış buzlu cam, içinden süzülen ışık.', 'free', ['#d8ecf7', '#ffffff']),
  item('ornament', 'ornaments', 'orn_teardrop_gold', 'Altın Damla', 'Uzun damla formunda altın süs.', 'free', ['#d9a441', '#ffe0a0']),
  item('ornament', 'ornaments', 'orn_icicle', 'Buz Sarkıtı', 'Dallardan sarkan şeffaf buz sarkıtı.', 'free', ['#cfe9ff', '#ffffff']),
  item('ornament', 'ornaments', 'orn_bell_brass', 'Pirinç Çan', 'Eskitilmiş pirinç, kırmızı kurdeleli çan.', 'free', ['#b8862b', '#a3122b']),
  item('ornament', 'ornaments', 'orn_pinecone', 'Kozalak', 'Uçları karlı, gerçek bir çam kozalağı.', 'free', ['#6b4426', '#f2f7ff']),
  item('ornament', 'ornaments', 'orn_candy_cane', 'Şeker Baston', 'Kırmızı-beyaz sarmal klasik baston.', 'free', ['#e0475e', '#ffffff']),
  item('ornament', 'ornaments', 'orn_snowflake_silver', 'Gümüş Kar Tanesi', 'İnce işlenmiş gümüş kar tanesi.', 'free', ['#dfe7f2', '#9fb3cc']),
  item('ornament', 'ornaments', 'orn_star_mini', 'Mini Yıldız', 'Dallar arasında parlayan küçük yıldız.', 'free', ['#f6c661', '#fff4d6']),
  item('ornament', 'ornaments', 'orn_heart_red', 'Kırmızı Kalp', 'Kadife dokulu, sevgiyle asılan bir kalp.', 'free', ['#b3122e', '#ff6b81']),
  item('ornament', 'ornaments', 'orn_bauble_aurora', 'Aurora Top', 'İçinde kutup ışıkları dalgalanan özel top.', 'purchasable', ['#5cf2b0', '#55e7ff', '#a78bfa'], 149),
  item('ornament', 'ornaments', 'orn_bell_crystal', 'Kristal Çan', 'Işığı kıran kesme kristal çan.', 'purchasable', ['#e9f6ff', '#9bd8ff'], 149),
  item('ornament', 'ornaments', 'orn_lantern_brass', 'Pirinç Fener', 'İçinde küçük bir mum yanan minik fener.', 'purchasable', ['#b8862b', '#ffcf7a'], 149),
  item('ornament', 'ornaments', 'orn_mushroom_glass', 'Cam Mantar', 'Avrupa geleneğinden benekli cam mantar.', 'purchasable', ['#d6283c', '#ffffff'], 149),
  item('ornament', 'ornaments', 'orn_bauble_galaxy', 'Galaksi Topu', 'Yıldız tozu ve nebula dolu derin bir küre.', 'deluxe', ['#2a1052', '#a78bfa', '#ff5fc8']),
  item('ornament', 'ornaments', 'orn_finial_royal', 'Kraliyet Sarkıtı', 'Katmanlı, altın işlemeli uzun sarkıt.', 'deluxe', ['#c8902c', '#7b1e3a']),
  item('ornament', 'ornaments', 'orn_snowglobe', 'Kar Küresi', 'İçinde minik bir köy olan kar küresi.', 'deluxe', ['#dff3ff', '#c8902c']),
  item('ornament', 'ornaments', 'orn_bauble_ember', 'Kor Top', 'İçinde sönmeyen bir kor parlayan top.', 'deluxe', ['#ff7a45', '#ffd36b']),
  item('ornament', 'ornaments', 'orn_snowflake_crystal', 'Kristal Kar Tanesi', 'Kar taneleriyle kazanılan buz kristali.', 'snowflakes', ['#e9f6ff', '#9bd8ff'], 40),
  item('ornament', 'ornaments', 'orn_bauble_ice', 'Buz Topu', 'İçi donmuş, ışığı kıran buz topu.', 'snowflakes', ['#bfe6ff', '#ffffff'], 30),
  item('ornament', 'ornaments', 'orn_bell_silver', 'Gümüş Çan', 'Parlak gümüş, ince sesli çan.', 'snowflakes', ['#d9e2ec', '#9fb3cc'], 35),
];

export const GIFTS: CatalogItem[] = [
  item('gift', 'gifts', 'gift_box_ruby', 'Yakut Kutu', 'Kırmızı kâğıt, altın kurdele.', 'free', ['#a3122b', '#f6c661']),
  item('gift', 'gifts', 'gift_box_gold', 'Altın Kutu', 'Altın kâğıt, krem kurdele.', 'free', ['#c8902c', '#f3ece0']),
  item('gift', 'gifts', 'gift_box_tall', 'Uzun Kutu', 'Uzun, çizgili, yeşil kurdeleli kutu.', 'free', ['#1d4d35', '#f3ece0']),
  item('gift', 'gifts', 'gift_hatbox', 'Şapka Kutusu', 'Yuvarlak, kadife kapaklı kutu.', 'free', ['#2b2a6b', '#f6c661']),
  item('gift', 'gifts', 'gift_stack', 'Hediye Yığını', 'Üst üste üç küçük paket.', 'free', ['#e0475e', '#55e7ff', '#f6c661']),
  item('gift', 'gifts', 'gift_box_velvet', 'Kadife Kutu', 'Altın mühürlü, kadife kaplı özel kutu.', 'deluxe', ['#5a0f22', '#f6c661']),
];

// Sezon karakteri: aldığın mektup ve hediyelerle büyüyen kar baykuşu.
export const CHARACTER = {
  name: 'Pırıl',
  species: 'kar baykuşu',
  stages: [
    { stage: 0, at: 0, title: 'Minik Pırıl', perk: 'Ağacının dibinde seni bekliyor.', reward: 0 },
    { stage: 1, at: 3, title: 'Atkılı Pırıl', perk: 'Kırmızı bir atkı taktı.', reward: 15 },
    { stage: 2, at: 10, title: 'Bereli Pırıl', perk: 'Örgü beresiyle ısındı.', reward: 30 },
    { stage: 3, at: 25, title: 'Fenerli Pırıl', perk: 'Gece için küçük bir fener buldu.', reward: 60 },
    { stage: 4, at: 50, title: 'Taçlı Pırıl', perk: 'Sezonun yıldızı oldu.', reward: 120 },
  ],
} as const;

export const WALLET_RULES = { daily: 10, firstTree: 20, messageSent: 2, messageSentDailyCap: 5, messageReceived: 1, messageReceivedDailyCap: 20 } as const;

export const EXTRAS: CatalogItem[] = [
  item('skirt', 'extras', 'skirt_knit', 'Örgü Etek', 'Kalın yün örgü ağaç eteği.', 'free', ['#e8e1d4', '#a3122b']),
  item('skirt', 'extras', 'skirt_velvet', 'Kadife Etek', 'Altın şeritli koyu kadife etek.', 'deluxe', ['#5a0f22', '#f6c661']),
  item('lights', 'extras', 'lights_warm', 'Sıcak Işıklar', 'Sarmal sıcak beyaz ışık zinciri.', 'free', ['#ffd9a0']),
  item('lights', 'extras', 'lights_multicolor', 'Renkli Işıklar', 'Klasik çok renkli ampuller.', 'free', ['#e0475e', '#55e7ff', '#f6c661', '#5cf2b0']),
  item('lights', 'extras', 'lights_aurora', 'Aurora Işıkları', 'Yavaşça renk değiştiren ışık zinciri.', 'deluxe', ['#5cf2b0', '#55e7ff', '#a78bfa']),
  item('garland', 'extras', 'garland_gold', 'Altın Sim', 'Ağaca sarılan altın sim şerit.', 'free', ['#f6c661']),
  item('garland', 'extras', 'garland_pearl', 'İnci Dizisi', 'Ağaca sarılan inci boncuk dizisi.', 'purchasable', ['#f3ece0'], 149),
];

export const PLANS: Plan[] = [
  {
    id: 'deluxe_monthly',
    name: 'Premium Deluxe',
    interval: 'month',
    priceCents: 499,
    perks: ['Tüm premium ağaç, sahne, topper ve süsler', 'Satın alınabilir tüm ürünler dahil', '20 ağaca kadar', 'Reklamsız deneyim', 'Öncelikli destek'],
  },
  {
    id: 'deluxe_season',
    name: 'Premium Deluxe · Sezon',
    interval: 'year',
    priceCents: 1999,
    badge: 'En avantajlı',
    perks: ['Aylık plandaki her şey', 'Bir yıl boyunca kesintisiz erişim', 'Gelecek sezonların yeni koleksiyonları', 'Reklamsız deneyim', 'Öncelikli destek'],
  },
];

export const ALL_ITEMS: CatalogItem[] = [...TREES, ...SCENES, ...TOPPERS, ...ORNAMENTS, ...GIFTS, ...EXTRAS];

const byId = new Map(ALL_ITEMS.map((i) => [i.id, i]));
const bySku = new Map(ALL_ITEMS.filter((i) => i.sku).map((i) => [i.sku as string, i]));

export const catalogItem = (id: string): CatalogItem | undefined => byId.get(id);
export const catalogBySku = (sku: string): CatalogItem | undefined => bySku.get(sku);
export const sceneById = (id: string): SceneItem | undefined => SCENES.find((s) => s.id === id);
export const planById = (id: string): Plan | undefined => PLANS.find((p) => p.id === id);

export const DECORATION_KINDS: ItemKind[] = ['ornament', 'gift', 'skirt', 'lights', 'garland', 'topper'];

export const AVATARS = ['av_snow', 'av_star', 'av_pine', 'av_ember', 'av_aurora', 'av_frost', 'av_candle', 'av_gift'] as const;

export const FREE_TREE_LIMIT = 3;
export const DELUXE_TREE_LIMIT = 20;
export const MESSAGES_PER_PAGE = 7;
export const MAX_LAYOUT_ITEMS = 400;

export function formatPrice(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}
