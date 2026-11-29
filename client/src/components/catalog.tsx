// Katalog görselleri ve seçiciler: motorla önceden işlenmiş küçük görseller (thumbs/*.webp),
// erişim rozetleri (ücretsiz / Deluxe / tekil premium / kar tanesi) ve kilit davranışı.
import type { ReactNode } from 'react';
import manifest from '../../../shared/asset-manifest.json' with { type: 'json' };
import thumbs from '../../../shared/thumbs-manifest.json' with { type: 'json' };
import { formatPrice, type CatalogItem } from '../../../shared/catalog.ts';
import { assetUrl, useSession } from '../lib/core.tsx';

const M = manifest as unknown as { models: Record<string, { v: string }>; env: Record<string, { v: string }> };
const T = thumbs as { thumbs: Record<string, string>; hero: Record<string, string> };

// ?v= görselin kendi içerik özeti: yeniden üretilen görsel, model aynı kalsa da tazelenir
export function thumbUrl(id: string) {
  const v = T.thumbs[id] ?? M.models[id]?.v ?? 'x';
  return assetUrl(`thumbs/${id}.webp?v=${v}`);
}

export function sceneThumbUrl(id: string) {
  const v = T.thumbs[`scene_${id}`] ?? M.models[id]?.v ?? 'x';
  return assetUrl(`thumbs/scene_${id}.webp?v=${v}`);
}

export function heroUrl(name: 'hero-wide' | 'hero-tall') {
  return assetUrl(`hero/${name}.webp?v=${T.hero[name] ?? 'x'}`);
}

export function useAccess() {
  const { session } = useSession();
  const access = session?.access;
  return (item: CatalogItem | undefined) => {
    if (!item) return false;
    if (item.access === 'free') return true;
    if (access?.deluxe) return true;
    return Boolean(item.sku && access?.items.includes(item.sku));
  };
}

export function AccessBadge({ item, owned }: { item: CatalogItem; owned: boolean }) {
  if (item.access === 'free') return null;
  if (owned) return <span className="badge badge--green">Sende</span>;
  if (item.access === 'deluxe') return <span className="badge badge--gold">Deluxe</span>;
  if (item.access === 'snowflakes') return <span className="badge badge--cyan">❄ {item.snowflakeCost}</span>;
  return <span className="badge badge--purple">{formatPrice(item.priceCents ?? 149)}</span>;
}

export function ItemThumb({ id, alt, scene = false, size }: { id: string; alt: string; scene?: boolean; size?: number }) {
  return <img className="thumb" src={scene ? sceneThumbUrl(id) : thumbUrl(id)} alt={alt} loading="lazy" decoding="async" width={size} height={size} draggable={false} />;
}

interface GridProps {
  items: CatalogItem[];
  selected?: string | null;
  onPick(item: CatalogItem, usable: boolean): void;
  compact?: boolean;
  scene?: boolean;
  footer?: (item: CatalogItem) => ReactNode;
  label: string;
}

export function ItemGrid({ items, selected, onPick, compact, scene, footer, label }: GridProps) {
  const usable = useAccess();
  return (
    <div className={`item-grid ${compact ? 'item-grid--compact' : ''} ${scene ? 'item-grid--scene' : ''}`} role="listbox" aria-label={label}>
      {items.map((it) => {
        const ok = usable(it);
        return (
          <button key={it.id} type="button" role="option" className="item" aria-selected={selected === it.id} data-locked={!ok} title={it.description} onClick={() => onPick(it, ok)}>
            <span className="item__art"><ItemThumb id={it.id} alt="" scene={scene} />{!ok && <span className="item__lock" aria-hidden="true">🔒</span>}</span>
            <span className="item__name">{it.name}</span>
            <span className="item__meta"><AccessBadge item={it} owned={ok && it.access !== 'free'} /></span>
            {footer?.(it)}
            <span className="sr-only">{ok ? '' : ' (kilitli)'}</span>
          </button>
        );
      })}
    </div>
  );
}
