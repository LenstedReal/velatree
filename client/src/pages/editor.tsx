// 3D düzenleyici (yalnızca ağaç sahibi): süs/hediye yerleştirme, sürükleyerek taşıma, döndürme,
// ölçekleme, gizleme, çoğaltma, silme, geri al/yinele, ışık-sim-etek seçimi, ağaç/sahne/tepe
// ayarları ve sürüm denetimli otomatik kayıt (PUT /trees/:id/layout, expectedRevision).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { EXTRAS, GIFTS, MAX_LAYOUT_ITEMS, ORNAMENTS, SCENES, TOPPERS, TREES, catalogItem, type CatalogItem } from '../../../shared/catalog.ts';
import type { Transform } from '../../../shared/schemas.ts';
import type { LayoutItem, PublicOrnament, TreeCharacter, TreeDetail, TreeViewer as ViewerInfo, Privacy } from '../../../shared/types.ts';
import { ApiError, Link, api, errorText, navigate, useAsync, useSeason, useSession, useTitle, useToast } from '../lib/core.tsx';
import { Button, EmptyState, ErrorState, Field, RequireUser } from '../ui.tsx';
import { TreeStage } from '../components/stage.tsx';
import { ItemGrid, ItemThumb, useAccess } from '../components/catalog.tsx';
import { UnlockDialog } from '../components/unlock.tsx';
import type { TreeViewer, ViewerState } from '../engine/viewer.ts';
import { layoutToItems, ornamentsToItems } from './tree.tsx';

interface TreeResponse { tree: TreeDetail; viewer: ViewerInfo; layout: { revision: number; items: LayoutItem[] }; character: TreeCharacter }
type Tab = 'ornaments' | 'gifts' | 'extras' | 'tree';
type SaveState = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

const IDENTITY: Transform = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: 1 };
const SHEET_QUERY = '(max-width: 1000px)';
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
const r3 = (n: number) => Math.round(n * 1000) / 1000;

export const PRIVACY: Record<Privacy, { label: string; hint: string }> = {
  public: { label: 'Herkese açık', hint: 'Keşfet ve Top 100’de görünebilir.' },
  unlisted: { label: 'Bağlantıyla', hint: 'Yalnızca bağlantıyı bilenler görür.' },
  friends: { label: 'Arkadaşlar', hint: 'Yalnızca arkadaşların görür ve süs bırakır.' },
  private: { label: 'Özel', hint: 'Yalnızca sen.' },
};

export function TreeEditor({ slug }: { slug: string }) {
  useTitle('Ağacı süsle');
  return <RequireUser><EditorInner slug={slug} /></RequireUser>;
}

function EditorInner({ slug }: { slug: string }) {
  const { session } = useSession();
  const { open, reveal } = useSeason();
  const toast = useToast();
  const usable = useAccess();
  const data = useAsync(() => api<TreeResponse>('GET', `/trees/${slug}`), [slug]);
  const decos = useAsync(() => api<{ items: PublicOrnament[] }>('GET', `/trees/${slug}/ornaments`), [slug]);
  const [tree, setTree] = useState<TreeDetail | null>(null);
  const [items, setItems] = useState<LayoutItem[]>([]);
  const [revision, setRevision] = useState(0);
  const [past, setPast] = useState<LayoutItem[][]>([]);
  const [future, setFuture] = useState<LayoutItem[][]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('ornaments');
  const [brush, setBrush] = useState<CatalogItem | null>(null);
  const [save, setSave] = useState<SaveState>('saved');
  const [locked, setLocked] = useState<CatalogItem | null>(null);
  const [sheet, setSheet] = useState(true);
  const viewer = useRef<TreeViewer | null>(null);
  const timer = useRef(0);
  const revRef = useRef(0);
  const itemsRef = useRef<LayoutItem[]>([]);
  itemsRef.current = items;
  revRef.current = revision;

  useEffect(() => {
    if (!data.data) return;
    if (!data.data.viewer.isOwner) { navigate(`/t/${slug}`, true); return; }
    setTree(data.data.tree);
    setItems(data.data.layout.items);
    setRevision(data.data.layout.revision);
    setPast([]); setFuture([]);
  }, [data.data, slug]);

  const retries = useRef(0);
  const persistRef = useRef<() => Promise<void>>(async () => {});
  const persist = useCallback(async () => {
    if (!tree) return;
    setSave('saving');
    try {
      const r = await api<{ revision: number }>('PUT', `/trees/${tree.id}/layout`, { expectedRevision: revRef.current, items: itemsRef.current });
      setRevision(r.revision);
      setSave('saved');
      retries.current = 0;
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REVISION_CONFLICT') { setSave('conflict'); toast('error', 'Ağaç başka bir sekmede değişti. En güncel hali yükleniyor…'); data.reload(); return; }
      setSave('error');
      // Bağlantı ya da sunucu kaynaklı hatada kendiliğinden yeniden dene (3 kez, artan aralıkla); uyarı yalnızca
      // ilk hatada çıkar. Doğrulama gibi kalıcı (4xx) hatalarda boşuna denenmez; "Tekrar kaydet" düğmesi kalır.
      const transient = !(e instanceof ApiError) || e.status === 0 || e.status === 429 || e.status >= 500;
      if (retries.current === 0) toast('error', errorText(e));
      if (transient && retries.current < 3) {
        retries.current += 1;
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => void persistRef.current(), 3000 * retries.current);
      }
    }
  }, [tree, toast, data]);
  persistRef.current = persist;

  const commit = useCallback((next: LayoutItem[]) => {
    setPast((p) => [...p.slice(-60), itemsRef.current]);
    setFuture([]);
    setItems(next);
    setSave('dirty');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void persist(), 1200);
  }, [persist]);

  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (save === 'dirty' || save === 'saving') { e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [save]);

  const undo = useCallback(() => setPast((p) => { if (!p.length) return p; const prev = p[p.length - 1]; setFuture((f) => [itemsRef.current, ...f]); setItems(prev); setSave('dirty'); clearTimeout(timer.current); timer.current = window.setTimeout(() => void persist(), 900); return p.slice(0, -1); }), [persist]);
  const redo = useCallback(() => setFuture((f) => { if (!f.length) return f; const [next, ...rest] = f; setPast((p) => [...p, itemsRef.current]); setItems(next); setSave('dirty'); clearTimeout(timer.current); timer.current = window.setTimeout(() => void persist(), 900); return rest; }), [persist]);

  const sel = items.find((i) => i.uid === selected) ?? null;
  const update = (u: string, patch: Partial<LayoutItem> | ((i: LayoutItem) => LayoutItem)) => commit(itemsRef.current.map((i) => (i.uid === u ? (typeof patch === 'function' ? patch(i) : { ...i, ...patch }) : i)));
  const remove = (u: string) => { commit(itemsRef.current.filter((i) => i.uid !== u)); setSelected(null); viewer.current?.select(null); };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) { e.preventDefault(); remove(selected); }
      else if (e.key === 'Escape') { setBrush(null); viewer.current?.cancelPlacement(); viewer.current?.select(null); setSelected(null); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });

  const state = useMemo<ViewerState | null>(() => {
    if (!tree) return null;
    return { modelId: tree.modelId, sceneId: tree.sceneId, topperId: tree.topperId, items: [...layoutToItems(items), ...ornamentsToItems(decos.data?.items ?? [])], characterStage: data.data?.character?.stage ?? 0 };
  }, [tree, items, decos.data, data.data]);

  function startBrush(item: CatalogItem, ok: boolean) {
    if (!ok) { setLocked(item); return; }
    if (itemsRef.current.length >= MAX_LAYOUT_ITEMS) { toast('error', `Bir ağaçta en fazla ${MAX_LAYOUT_ITEMS} süs olabilir.`); return; }
    setBrush(item);
    setSelected(null);
    viewer.current?.select(null);
    viewer.current?.beginPlacement(item.id, item.kind === 'gift' ? 'gift' : 'ornament').catch(() => { setBrush(null); toast('error', 'Model yüklenemedi.'); });
    // Panel 1000 piksele kadar alttan açılır (features.css); süs seçilince küçülsün ki ağaç ve "Bitti" görünsün
    if (matchMedia(SHEET_QUERY).matches) setSheet(false);
  }
  function stopBrush() { setBrush(null); viewer.current?.cancelPlacement(); }
  function placed(t: Transform) {
    if (!brush) return;
    if (itemsRef.current.length >= MAX_LAYOUT_ITEMS) { stopBrush(); return; }
    const jitter = brush.kind === 'ornament' ? { ...t, rotation: { ...t.rotation, z: r3((Math.random() - 0.5) * 0.25) } } : t;
    commit([...itemsRef.current, { uid: uid(), catalogId: brush.id, transform: jitter, visible: true }]);
  }
  function setExtra(kind: 'lights' | 'garland' | 'skirt', id: string | null) {
    const rest = itemsRef.current.filter((i) => catalogItem(i.catalogId)?.kind !== kind);
    if (id) {
      const it = catalogItem(id);
      if (it && !usable(it)) { setLocked(it); return; }
      rest.push({ uid: uid(), catalogId: id, transform: IDENTITY, visible: true });
    }
    commit(rest);
  }
  async function patchTree(changes: Record<string, unknown>) {
    if (!tree) return;
    try {
      const r = await api<{ tree: TreeDetail }>('PATCH', `/trees/${tree.id}`, { ...changes, expectedRevision: revRef.current });
      setTree(r.tree);
      setRevision(r.tree.revision);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'REVISION_CONFLICT') { toast('error', 'Ağaç başka bir yerde değişti; yenileniyor.'); data.reload(); }
      else toast('error', errorText(e));
    }
  }
  function pickTreeOption(item: CatalogItem, ok: boolean, key: 'modelId' | 'sceneId' | 'topperId') {
    if (!ok) { setLocked(item); return; }
    void patchTree({ [key]: item.id });
  }

  if (data.error) return <div className="page shell shell--narrow"><ErrorState text={data.error.message} onRetry={data.reload} /></div>;
  if (!open && !reveal) return <div className="page shell shell--narrow"><EmptyState icon="🌙" title="Sezon kapalı" text="Düzenleyici 24 Kasım’da yeniden açılır." action={<Link to="/" className="btn btn--primary">Ana sayfa</Link>} /></div>;
  const counts = { ornaments: items.filter((i) => catalogItem(i.catalogId)?.kind === 'ornament').length, gifts: items.filter((i) => catalogItem(i.catalogId)?.kind === 'gift').length };
  const current = (kind: string) => items.find((i) => catalogItem(i.catalogId)?.kind === kind)?.catalogId ?? null;
  const selItem = sel ? catalogItem(sel.catalogId) : null;

  return (
    <div className="editor">
      <div className="editor__stage">
        <TreeStage
          state={state}
          mode="edit"
          intro={false}
          autoRotate={false}
          label="3D ağaç düzenleyici"
          onViewer={(v) => { viewer.current = v; }}
          onSelect={(u) => {
            const id = u && u.startsWith('L:') ? u.slice(2) : null;
            setSelected(id);
            // Telefonda süs seçilince panel küçülür; seçili süs kutusu (döndür, boyut, sil) panelin altında kalmasın
            if (id && matchMedia(SHEET_QUERY).matches) setSheet(false);
          }}
          onPlace={placed}
          onDragEnd={(u, t) => { if (u.startsWith('L:')) update(u.slice(2), { transform: t }); }}
        >
          <div className="editor__top">
            <Link to={`/t/${slug}`} className="btn btn--secondary btn--sm">← Ağaca dön</Link>
            <div className="editor__save glass" data-state={save} role="status">{{ saved: 'Kaydedildi ✓', dirty: 'Değişiklikler var…', saving: 'Kaydediliyor…', error: 'Kaydedilemedi', conflict: 'Çakışma — yenilendi' }[save]}</div>
            <div className="row">
              <button className="btn btn--ghost btn--sm" onClick={undo} disabled={!past.length} aria-label="Geri al" title="Geri al (Ctrl+Z)">↶</button>
              <button className="btn btn--ghost btn--sm" onClick={redo} disabled={!future.length} aria-label="Yinele" title="Yinele (Ctrl+Shift+Z)">↷</button>
              {save === 'error' && <button className="btn btn--secondary btn--sm" onClick={() => { retries.current = 0; void persist(); }}>Tekrar kaydet</button>}
            </div>
          </div>
          {brush && (
            <div className="placebar glass" role="status">
              <span className="placebar__art"><ItemThumb id={brush.id} alt="" /></span>
              <div><b>{brush.name}</b><small className="muted">{brush.kind === 'gift' ? 'Ağacın dibinde bir yere dokun.' : 'Dallara dokunarak as; istediğin kadar tekrarla.'}</small></div>
              <button className="btn btn--gold btn--sm" onClick={stopBrush}>Bitti</button>
            </div>
          )}
          {sel && selItem && !brush && (
            <div className="inspector glass" role="region" aria-label="Seçili süs">
              <div className="row between"><span className="row"><span className="inspector__art"><ItemThumb id={sel.catalogId} alt="" /></span><b>{selItem.name}</b></span><button className="btn btn--ghost btn--sm" onClick={() => { setSelected(null); viewer.current?.select(null); }} aria-label="Seçimi kaldır">✕</button></div>
              <label className="slider"><span>Döndür</span><input type="range" min={-3.14} max={3.14} step={0.01} value={sel.transform.rotation.y} onChange={(e) => update(sel.uid, (i) => ({ ...i, transform: { ...i.transform, rotation: { ...i.transform.rotation, y: r3(Number(e.target.value)) } } }))} /></label>
              <label className="slider"><span>Boyut</span><input type="range" min={0.6} max={1.8} step={0.01} value={sel.transform.scale} onChange={(e) => update(sel.uid, (i) => ({ ...i, transform: { ...i.transform, scale: r3(Number(e.target.value)) } }))} /></label>
              <p className="field__hint" style={{ margin: 0 }}>Taşımak için süsü sürükle.</p>
              <div className="row">
                <button className="btn btn--secondary btn--sm" onClick={() => { const copy = { ...sel, uid: uid(), transform: { ...sel.transform, position: { ...sel.transform.position, y: r3(Math.min(2.1, sel.transform.position.y + 0.12)) } } }; commit([...itemsRef.current, copy]); }}>Çoğalt</button>
                <button className="btn btn--secondary btn--sm" onClick={() => update(sel.uid, { visible: !sel.visible })}>{sel.visible ? 'Gizle' : 'Göster'}</button>
                <button className="btn btn--danger btn--sm" onClick={() => remove(sel.uid)}>Sil</button>
              </div>
            </div>
          )}
        </TreeStage>
      </div>

      <aside className={`editor__panel glass ${sheet ? 'is-open' : ''}`} aria-label="Düzenleme paneli">
        <button className="editor__grip" onClick={() => setSheet((s) => !s)} aria-expanded={sheet} aria-label={sheet ? 'Paneli küçült' : 'Paneli aç'}><i /></button>
        <div className="editor__tabs" role="tablist">
          {([['ornaments', `Süsler (${counts.ornaments})`], ['gifts', `Hediyeler (${counts.gifts})`], ['extras', 'Işık & sim'], ['tree', 'Ağaç']] as Array<[Tab, string]>).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={tab === k} onClick={() => { setTab(k); setSheet(true); }}>{l}</button>
          ))}
        </div>
        <div className="editor__body">
          {!tree && <div className="skeleton" style={{ height: 300 }} />}
          {tree && tab === 'ornaments' && (
            <div className="stack">
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>Bir süs seç, sonra ağaçta asmak istediğin yere dokun. Seçili süsü sürükleyerek taşıyabilirsin.</p>
              <ItemGrid items={ORNAMENTS} selected={brush?.id} onPick={startBrush} compact label="Süs kataloğu" />
              <p className="field__hint">{items.length}/{MAX_LAYOUT_ITEMS} öğe · Ziyaretçilerin bıraktığı süsler ayrıca görünür.</p>
            </div>
          )}
          {tree && tab === 'gifts' && (
            <div className="stack">
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>Ağacın dibine kendi hediye kutularını yerleştir. (Ziyaretçi hediyeleri kartlarıyla birlikte gelir.)</p>
              <ItemGrid items={GIFTS} selected={brush?.id} onPick={startBrush} compact label="Hediye kutuları" />
            </div>
          )}
          {tree && tab === 'extras' && (
            <div className="stack" style={{ gap: 18 }}>
              {(['lights', 'garland', 'skirt'] as const).map((kind) => (
                <div key={kind} className="stack" style={{ gap: 8 }}>
                  <b>{{ lights: 'Işık zinciri', garland: 'Sim ve diziler', skirt: 'Ağaç eteği' }[kind]}</b>
                  <div className="item-grid item-grid--compact">
                    <button type="button" className="item" aria-selected={!current(kind)} onClick={() => setExtra(kind, null)}><span className="item__art item__art--none">∅</span><span className="item__name">Yok</span></button>
                    {EXTRAS.filter((e) => e.kind === kind).map((e) => (
                      <button key={e.id} type="button" className="item" aria-selected={current(kind) === e.id} data-locked={!usable(e)} onClick={() => setExtra(kind, e.id)}>
                        <span className="item__art"><ItemThumb id={e.id} alt="" />{!usable(e) && <span className="item__lock">🔒</span>}</span>
                        <span className="item__name">{e.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
          {tree && tab === 'tree' && (
            <div className="stack" style={{ gap: 18 }}>
              <Field label="Ağacın adı"><input className="input" defaultValue={tree.title} maxLength={48} onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== tree.title) void patchTree({ title: v }); }} /></Field>
              <div className="stack" style={{ gap: 8 }}><b>Ağaç modeli</b><ItemGrid items={TREES} selected={tree.modelId} onPick={(i, ok) => pickTreeOption(i, ok, 'modelId')} compact label="Ağaç modelleri" /></div>
              <div className="stack" style={{ gap: 8 }}><b>Sahne</b><ItemGrid items={SCENES} selected={tree.sceneId} onPick={(i, ok) => pickTreeOption(i, ok, 'sceneId')} compact scene label="Sahneler" /></div>
              <div className="stack" style={{ gap: 8 }}><b>Tepe süsü</b><ItemGrid items={TOPPERS} selected={tree.topperId} onPick={(i, ok) => pickTreeOption(i, ok, 'topperId')} compact label="Tepe süsleri" /></div>
              <div className="stack" style={{ gap: 8 }}>
                <b>Gizlilik</b>
                <div className="segmented segmented--wrap" role="group" aria-label="Gizlilik">{(Object.keys(PRIVACY) as Privacy[]).map((p) => <button key={p} aria-pressed={tree.privacy === p} onClick={() => void patchTree({ privacy: p })}>{PRIVACY[p].label}</button>)}</div>
                <span className="field__hint">{PRIVACY[tree.privacy].hint}{tree.privacy === 'public' && !session?.user?.emailVerified ? ' Herkese açmak için e-postanı doğrulamalısın.' : ''}</span>
              </div>
              <label className="row between"><span>Mesajlara açık</span><span className="switch"><input type="checkbox" checked={tree.allowMessages} onChange={(e) => void patchTree({ allowMessages: e.target.checked })} /><span /></span></label>
              <DeleteTree tree={tree} />
            </div>
          )}
        </div>
      </aside>
      {locked && <UnlockDialog item={locked} onClose={() => setLocked(null)} />}
    </div>
  );
}

function DeleteTree({ tree }: { tree: TreeDetail }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <div className="danger-zone">
      <b>Tehlikeli bölge</b>
      <p className="muted" style={{ margin: '4px 0 10px', fontSize: 13 }}>Ağacı silersen ona bırakılan tüm süsler ve mühürlü mektuplar da kalıcı olarak silinir.</p>
      <Button busy={busy} className="btn btn--danger btn--sm" onClick={async () => {
        if (!confirm(`“${tree.title}” ve tüm mektupları kalıcı olarak silinsin mi?`)) return;
        setBusy(true);
        try { await api('DELETE', `/trees/${tree.id}`); toast('success', 'Ağaç silindi.'); navigate('/dashboard'); } catch (e) { toast('error', errorText(e)); setBusy(false); }
      }}>Ağacı sil</Button>
    </div>
  );
}
