// 3D sahne bileşeni: TreeViewer'ın yaşam döngüsünü React'e bağlar. WebGL2 yoksa ya da motor
// başlatılamazsa 2D ışık ağacına (lightTree) zarifçe düşer; kullanıcı bunu küçük bir notla görür.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Transform } from '../../../shared/schemas.ts';
import { sceneById } from '../../../shared/catalog.ts';
import type { TreeViewer, ViewerItem, ViewerState } from '../engine/viewer.ts';
import { preloadEngine, webgl2Supported } from '../engine/caps.ts';
import { createLightTree, type LightTree } from '../visual/lightTree.ts';
import { PUBLIC, readQuality } from '../lib/core.tsx';

export interface StageHandlers {
  onHover?(item: ViewerItem | null, x: number, y: number): void;
  onTap?(item: ViewerItem | null): void;
  onSelect?(uid: string | null): void;
  onPlace?(t: Transform): void;
  onDragEnd?(uid: string, t: Transform): void;
}

interface Props extends StageHandlers {
  state: ViewerState | null;
  mode?: 'view' | 'edit';
  intro?: boolean;
  autoRotate?: boolean;
  className?: string;
  label: string;
  onViewer?(v: TreeViewer | null): void;
  children?: ReactNode;
}

type Phase = 'loading' | 'ready' | 'fallback' | 'lost';

export function TreeStage({ state, mode = 'view', intro = true, autoRotate = true, className = '', label, onViewer, children, ...handlers }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const viewer = useRef<TreeViewer | null>(null);
  const fallback = useRef<LightTree | null>(null);
  const cb = useRef(handlers);
  cb.current = handlers;
  const [phase, setPhase] = useState<Phase>('loading');
  const [progress, setProgress] = useState(0);
  const [hint, setHint] = useState(false);
  const [note, setNote] = useState('');
  const latest = useRef(state);
  latest.current = state;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let disposed = false;
    let hintTimer = 0;
    const startFallback = (why: string) => {
      if (disposed || fallback.current) return;
      const scene = sceneById(latest.current?.sceneId ?? 'aurora');
      const fresh = document.createElement('canvas');
      fresh.className = el.className;
      fresh.setAttribute('aria-hidden', 'true');
      el.replaceWith(fresh);
      (canvas as { current: HTMLCanvasElement | null }).current = fresh;
      fallback.current = createLightTree({ canvas: fresh, palette: scene?.theme.lights, glow: scene?.theme.glow, intro: true });
      setNote(why);
      setPhase('fallback');
    };
    if (!webgl2Supported()) { startFallback('Cihazın WebGL2 desteklemiyor; ağaç ışık modunda gösteriliyor.'); return () => { disposed = true; fallback.current?.destroy(); fallback.current = null; }; }
    // Motor ayrı bir paket: vitrin sayfaları onu hiç indirmez, ilk 3D sahnede bir kez gelir.
    preloadEngine()
      .then((mod) => {
        if (disposed) throw new Error('disposed');
        setProgress(0.05);
        return mod.TreeViewer.create({
          canvas: el,
          assetsBaseUrl: PUBLIC.ASSETS_BASE_URL,
          quality: readQuality(),
          intro,
          autoRotate,
          onProgress: (p) => setProgress(p),
          onHover: (i, x, y) => cb.current.onHover?.(i, x, y),
          onTap: (i) => cb.current.onTap?.(i),
          onSelect: (u) => cb.current.onSelect?.(u),
          onPlace: (t) => cb.current.onPlace?.(t),
          onDragEnd: (u, t) => cb.current.onDragEnd?.(u, t),
          onWheelHint: () => { setHint(true); clearTimeout(hintTimer); hintTimer = window.setTimeout(() => setHint(false), 1800); },
          onContextLost: (lost) => setPhase(lost ? 'lost' : 'ready'),
          onQualityChange: (q) => setNote(q === 'low' ? 'Akıcılık için görüntü kalitesi otomatik düşürüldü.' : ''),
        });
      })
      .then(async (v) => {
        if (disposed) { v.destroy(); return; }
        viewer.current = v;
        v.setMode(mode);
        onViewer?.(v);
        if (latest.current) await v.setState(latest.current);
        if (!disposed) setPhase('ready');
      })
      .catch((err) => {
        if (disposed) return;
        console.warn('3D başlatılamadı', err);
        startFallback(navigator.onLine === false ? 'Bağlantı yok; ağaç ışık modunda gösteriliyor.' : '3D sahne bu cihazda başlatılamadı; ışık modunda gösteriliyor.');
      });
    const onQuality = () => { const q = readQuality(); if (viewer.current && q !== 'auto') viewer.current.setQuality(q); };
    addEventListener('quality:change', onQuality);
    return () => {
      disposed = true;
      clearTimeout(hintTimer);
      removeEventListener('quality:change', onQuality);
      onViewer?.(null);
      viewer.current?.destroy();
      viewer.current = null;
      fallback.current?.destroy();
      fallback.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!state) return;
    if (viewer.current) viewer.current.setState(state).catch((e) => console.warn(e));
    if (fallback.current) {
      const scene = sceneById(state.sceneId);
      fallback.current.setOrnaments(state.items.filter((i) => i.kind === 'ornament').map((i) => ({ id: i.uid, x: i.transform.position.x, y: i.transform.position.y, z: i.transform.position.z, color: '#ffd36b', label: i.label })));
      if (scene) fallback.current.setPalette?.(scene.theme.lights, scene.theme.glow);
    }
  }, [state]);

  useEffect(() => { viewer.current?.setMode(mode); }, [mode]);

  return (
    <div className={`stage ${className}`} data-phase={phase}>
      <canvas ref={canvas} className="stage__canvas" role="img" aria-label={label} tabIndex={0} />
      {phase === 'loading' && (
        <div className="stage__loader" role="status" aria-live="polite">
          <div className="stage__ring" aria-hidden="true" />
          <span className="mono">3D SAHNE HAZIRLANIYOR · {Math.round(progress * 100)}%</span>
          <div className="stage__meter"><i style={{ transform: `scaleX(${Math.max(0.04, progress)})` }} /></div>
        </div>
      )}
      {phase === 'lost' && <div className="stage__loader" role="status"><span className="mono">GRAFİK BAĞLAMI YENİLENİYOR…</span></div>}
      {hint && <div className="stage__hint" role="status">Yakınlaştırmak için Ctrl / ⌘ + kaydır ya da iki parmakla sıkıştır</div>}
      {note && <div className="stage__note" role="note">{note}</div>}
      {children}
    </div>
  );
}
