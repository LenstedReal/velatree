// Motoru yüklemeden çalışan küçük yetenek kontrolleri. Vitrin sayfaları bunları kullanır;
// asıl motor (viewer.ts ve bağımlılıkları) ancak bir 3D sahne açılınca dinamik olarak indirilir.
export type QualityLevel = 'low' | 'medium' | 'high';

export function webgl2Supported(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2'));
  } catch {
    return false;
  }
}

export function detectQuality(): QualityLevel {
  const nav = navigator as Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };
  if (nav.connection?.saveData) return 'low';
  const mem = nav.deviceMemory ?? 8;
  const cores = nav.hardwareConcurrency ?? 4;
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (mem <= 2 || cores <= 2) return 'low';
  if (coarse || mem <= 4 || Math.min(screen.width, screen.height) < 500) return 'medium';
  return 'high';
}

/** Motor paketini önceden ısıtır (ör. kullanıcı "Ağacını oluştur"un üzerine geldiğinde). */
type EngineModule = typeof import('./viewer.ts');
let preload: Promise<EngineModule> | null = null;
export function preloadEngine(): Promise<EngineModule> {
  preload ??= import('./viewer.ts').catch((e) => { preload = null; throw e; });
  return preload;
}
