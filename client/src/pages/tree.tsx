// Ağaç sayfası: gerçek 3D sahne, ziyaretçi için süs/mektup/hediye bırakma (ağaçta yer seçerek),
// sahip için paylaşım, hikâye görseli, düzenleyici ve gelen kutusu kısayolları.
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { GIFTS, ORNAMENTS, catalogItem, sceneById, type CatalogItem } from '../../../shared/catalog.ts';
import type { Transform } from '../../../shared/schemas.ts';
import type { LayoutItem, MessageDetail, PublicOrnament, TreeCharacter, TreeDetail, TreeViewer as ViewerInfo } from '../../../shared/types.ts';
import { ApiError, Link, PUBLIC, api, errorText, formatDate, formatDay, navigate, shareLink, useAsync, useSeason, useSession, useTitle, useToast, writeQuality, readQuality, type QualityPref } from '../lib/core.tsx';
import { Button, Countdown, EmptyState, Envelope, ErrorState, Field, GiftBox, Modal } from '../ui.tsx';
import { TreeStage } from '../components/stage.tsx';
import { ItemGrid, ItemThumb } from '../components/catalog.tsx';
import { UnlockDialog } from '../components/unlock.tsx';
import type { TreeViewer, ViewerItem, ViewerState, ItemKind } from '../engine/viewer.ts';

interface TreeResponse { tree: TreeDetail; viewer: ViewerInfo; layout: { revision: number; items: LayoutItem[] }; character: TreeCharacter }

const STATIC_KINDS = new Set(['skirt', 'lights', 'garland']);

export function layoutToItems(layout: LayoutItem[]): ViewerItem[] {
  return layout.flatMap((l) => {
    const kind = catalogItem(l.catalogId)?.kind;
    if (!kind || !['ornament', 'gift', 'skirt', 'lights', 'garland'].includes(kind)) return [];
    return [{ uid: `L:${l.uid}`, catalogId: l.catalogId, kind: kind as ItemKind, transform: l.transform, visible: l.visible, source: 'layout' as const }];
  });
}

export function ornamentsToItems(list: PublicOrnament[]): ViewerItem[] {
  return list.map((o) => ({ uid: `M:${o.id}`, catalogId: o.catalogId, kind: o.kind, transform: o.transform, source: 'message' as const, label: `${o.senderName ?? 'Anonim'} · ${formatDay(o.createdAt)}` }));
}

export function TreePage({ slug }: { slug: string }) {
  const { session } = useSession();
  const { open, reveal, season } = useSeason();
  const toast = useToast();
  const state = useAsync(() => api<TreeResponse>('GET', `/trees/${slug}`), [slug, session?.user?.id]);
  const ornaments = useAsync(() => api<{ items: PublicOrnament[] }>('GET', `/trees/${slug}/ornaments`), [slug, session?.user?.id]);
  const [extra, setExtra] = useState<PublicOrnament[]>([]);
  const viewer = useRef<TreeViewer | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ text: string; x: number; y: number } | null>(null);
  const [card, setCard] = useState<ViewerItem | null>(null);
  const [composer, setComposer] = useState<null | { kind: 'note' | 'letter' | 'gift' }>(null);
  const [placing, setPlacing] = useState<null | { catalogId: string; kind: 'ornament' | 'gift'; ready: boolean; resolve(t: Transform | null): void }>(null);
  const [pending, setPending] = useState<Transform | null>(null);
  const [story, setStory] = useState(false);
  const [letter, setLetter] = useState<MessageDetail | null>(null);
  const [quality, setQuality] = useState<QualityPref>(readQuality());
  useTitle(state.data?.tree.title ?? 'Ağaç');

  useEffect(() => { setExtra([]); }, [slug]);
  const viewerState = useMemo<ViewerState | null>(() => {
    if (!state.data) return null;
    const t = state.data.tree;
    const all = [...(ornaments.data?.items ?? []), ...extra.filter((e) => !ornaments.data?.items.some((o) => o.id === e.id))];
    return { modelId: t.modelId, sceneId: t.sceneId, topperId: t.topperId, items: [...layoutToItems(state.data.layout.items), ...ornamentsToItems(all)], characterStage: state.data.character?.stage ?? 0 };
  }, [state.data, ornaments.data, extra]);

  if (state.error) {
    return <div className="page shell shell--narrow">{state.error.status === 404 ? <EmptyState icon="🔒" title="Bu ağaç bulunamadı" text="Ağaç silinmiş, özel ya da yalnızca arkadaşlara açık olabilir. Bağlantıyı kontrol et ya da sahibine arkadaşlık isteği gönder." action={<Link to="/discover" className="btn btn--primary">Keşfet’e git</Link>} /> : <ErrorState text={state.error.message} onRetry={state.reload} />}</div>;
  }
  const data = state.data;
  const t = data?.tree;
  const info = data?.viewer;
  const scene = sceneById(t?.sceneId ?? 'aurora');
  const archived = Boolean(t && season && t.seasonId !== season.id);
  const shareUrl = t ? `${location.origin}/t/${t.slug}` : location.href;

  function placeOn(catalogId: string, kind: 'ornament' | 'gift'): Promise<Transform | null> {
    return new Promise((resolve) => {
      const v = viewer.current;
      if (!v) { resolve(null); return; }
      setPending(null);
      setPlacing({ catalogId, kind, ready: false, resolve });
      v.beginPlacement(catalogId, kind)
        .then(() => setPlacing((p) => (p && p.catalogId === catalogId ? { ...p, ready: true } : p)))
        .catch(() => { setPlacing(null); resolve(null); toast('error', 'Süs yüklenemedi; rastgele bir dala asılacak.'); });
      stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  }
  function finishPlacement(tr: Transform | null) {
    viewer.current?.cancelPlacement();
    placing?.resolve(tr);
    setPlacing(null);
    setPending(null);
  }
  async function share() {
    if (!t) return;
    const r = await shareLink(shareUrl, t.title, 'Ağacıma bir süs ve mühürlü mektup bırak; 1 Ocak’ta birlikte açalım ✦');
    if (r === 'copied') toast('success', 'Bağlantı kopyalandı.');
  }
  async function openLetter(item: ViewerItem) {
    const deco = [...(ornaments.data?.items ?? []), ...extra].find((o) => `M:${o.id}` === item.uid);
    if (!deco?.messageId) return;
    try { setLetter(await api<MessageDetail>('GET', `/messages/${deco.messageId}`)); } catch (e) { toast('error', errorText(e)); }
  }

  return (
    <div className="page page--stage">
      <div className="shell">
        <div ref={stageRef} className="tree-view glass">
          <TreeStage
            state={viewerState}
            label={t ? `${t.title}: ${t.stats.ornaments} süslü 3D yılbaşı ağacı` : '3D yılbaşı ağacı'}
            onViewer={(v) => { viewer.current = v; }}
            onHover={(item, x, y) => {
              const r = stageRef.current?.getBoundingClientRect();
              if (!item || !r || !item.label) { setHover(null); return; }
              setHover({ text: `${catalogItem(item.catalogId)?.name ?? 'Süs'} · ${item.label}`, x: x - r.left, y: y - r.top });
            }}
            onTap={(item) => {
              if (!item || placing) return;
              if (info?.isOwner && reveal && item.source === 'message') { void openLetter(item); return; }
              setCard(item);
            }}
            onPlace={(tr) => {
              if (!placing) return;
              if (matchMedia('(pointer: coarse)').matches) { setPending(tr); viewer.current?.showGhostAt(tr); }
              else finishPlacement(tr);
            }}
          >
            {hover && !placing && <div className="tooltip" style={{ left: hover.x, top: hover.y }}>{hover.text}</div>}
            {t && !placing && (
              <div className="tree-view__hud">
                <div className="tree-view__title glass">
                  <span className="eyebrow">{scene?.name.toUpperCase()} · <Link to={`/u/${t.owner.handle}`}>{t.owner.displayName.toUpperCase()}</Link></span>
                  <h1 className="h3" style={{ marginTop: 6, fontSize: 'clamp(20px, 3vw, 28px)' }}>{t.title}</h1>
                  <span className="tree-card__stats" style={{ marginTop: 6 }}><span>✦ {t.stats.ornaments} süs</span><span>🎁 {t.stats.gifts}</span><span>◉ {t.stats.views} ziyaret</span>{archived && <span className="badge">Arşiv</span>}</span>
                </div>
                {season && (open ? <Countdown target={season.unlockAt} /> : <div className="countdown glass"><span className="countdown__label"><b className="text-gold">Mühürler kırıldı ✦</b>{reveal ? 'Mektuplar açık' : 'Sezon kapandı'}</span></div>)}
              </div>
            )}
            {placing && (
              <div className="placebar glass" role="status">
                <span className="placebar__art"><ItemThumb id={placing.catalogId} alt="" /></span>
                <div>
                  <b>{!placing.ready ? 'Hazırlanıyor…' : pending ? 'Burası mı?' : placing.kind === 'gift' ? 'Hediyeni ağacın dibine koy' : 'Süsünü asmak istediğin dala dokun'}</b>
                  <small className="muted">{pending ? 'Onayla ya da başka bir yere dokun.' : 'Sahneyi çevirmek için sürükle; yeri seçmek için dokun.'}</small>
                </div>
                <div className="row">
                  {pending && <button className="btn btn--gold btn--sm" onClick={() => finishPlacement(pending)}>Burası ✓</button>}
                  <button className="btn btn--secondary btn--sm" onClick={() => finishPlacement(null)}>Rastgele as</button>
                </div>
              </div>
            )}
            {t && info && !placing && (
              <div className="tree-view__bottom">
                {info.isOwner ? (
                  <div className="row">
                    {(open || reveal) && !archived && <Link to={`/t/${t.slug}/edit`} className="btn btn--gold">✎ Ağacı süsle</Link>}
                    <button className="btn btn--secondary" onClick={share}>Bağlantıyı paylaş</button>
                    <Link to={`/t/${t.slug}/inbox`} className="btn btn--secondary">{reveal ? 'Mektuplarını oku' : 'Mektuplarım'} ({t.stats.messages})</Link>
                  </div>
                ) : (
                  <div className="row">
                    <button className="btn btn--gold btn--lg" disabled={!info.canMessage} onClick={() => setComposer({ kind: 'note' })}>✦ Süs ve mektup bırak</button>
                    <button className="btn btn--secondary btn--lg" disabled={!info.canMessage} onClick={() => setComposer({ kind: 'gift' })}>🎁 Hediye bırak</button>
                    {!info.canMessage && info.reason && <span className="glass tree-view__reason">{info.reason} {!session?.user && <Link to={`/login?next=/t/${t.slug}`}>Giriş yap</Link>}</span>}
                  </div>
                )}
                <div className="row tree-view__tools">
                  <button className="btn btn--ghost btn--sm" onClick={() => setStory(true)} title="Hikâye görseli oluştur">📸 <span className="hide-sm">Hikâye</span></button>
                  {!info.isOwner && <button className="btn btn--ghost btn--sm" onClick={share}>↗ <span className="hide-sm">Paylaş</span></button>}
                  <button className="btn btn--ghost btn--sm" onClick={() => { const el = stageRef.current; if (!el) return; if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen?.().catch(() => {}); }} title="Tam ekran">⤢</button>
                  <select className="select select--sm" aria-label="Görüntü kalitesi" value={quality} onChange={(e) => { const q = e.target.value as QualityPref; setQuality(q); writeQuality(q); }}>
                    <option value="auto">Kalite: otomatik</option><option value="high">Yüksek</option><option value="medium">Orta</option><option value="low">Düşük (pil dostu)</option>
                  </select>
                </div>
              </div>
            )}
          </TreeStage>
        </div>

        {t && (
          <section className="tree-info">
            <div className="glass card stack">
              <span className="eyebrow eyebrow--gold">BU AĞAÇ</span>
              <p style={{ margin: 0 }}><b>{t.owner.displayName}</b> bu ağacı {formatDay(t.createdAt)} tarihinde kurdu. {t.stats.messages} mesaj mühürlü {open ? 'bekliyor' : 'idi'}.</p>
              <div className="timeline">
                <span data-on={true}>24 Kas · Sezon açıldı</span>
                <span data-on={!open}>1 Oca 00:00 · Mühürler açılır</span>
                <span data-on={season?.phase === 'closed'}>31 Oca · Sezon kapanır</span>
              </div>
              <div className="row">
                <input className="input input--copy" readOnly value={shareUrl} onFocus={(e) => e.currentTarget.select()} aria-label="Ağaç bağlantısı" />
                <button className="btn btn--secondary btn--sm" onClick={async () => { await navigator.clipboard.writeText(shareUrl).catch(() => {}); toast('success', 'Kopyalandı.'); }}>Kopyala</button>
              </div>
              <div className="row share-row">
                <a className="btn btn--ghost btn--sm" target="_blank" rel="noopener noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Ağacıma bir süs bırak ✦ ${shareUrl}`)}`}>WhatsApp</a>
                <a className="btn btn--ghost btn--sm" target="_blank" rel="noopener noreferrer" href={`https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent('Ağacıma bir süs bırak ✦')}`}>Telegram</a>
                <a className="btn btn--ghost btn--sm" target="_blank" rel="noopener noreferrer" href={`https://x.com/intent/post?text=${encodeURIComponent('Ağacıma bir süs bırak ✦')}&url=${encodeURIComponent(shareUrl)}`}>X</a>
              </div>
            </div>
            <div className="glass card stack piril-card">
              <span className="eyebrow">SEZON KARAKTERİ</span>
              <div className="row" style={{ alignItems: 'center' }}>
                <span className="piril-card__art"><ItemThumb id="piril" alt="Pırıl" /></span>
                <div><b>{data?.character?.name ?? 'Pırıl'} · aşama {data?.character?.stage ?? 0}</b><p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>Kar baykuşu Pırıl, ağaca gelen her mektupla büyür: atkı, bere, fener ve sonunda taç.</p></div>
              </div>
              {info?.isOwner && <Link to="/piril" className="btn btn--ghost btn--sm" style={{ justifySelf: 'start' }}>Pırıl’ı ziyaret et →</Link>}
            </div>
          </section>
        )}
      </div>

      {composer && t && (
        <Composer
          slug={t.slug}
          initialKind={composer.kind}
          hidden={Boolean(placing)}
          onPlace={placeOn}
          onClose={() => { setComposer(null); finishPlacement(null); }}
          onSent={(o) => { setExtra((x) => [...x, o]); state.reload(); }}
        />
      )}
      {card && !placing && (
        <Modal title="Süs" onClose={() => setCard(null)}>
          <div className="stack" style={{ textAlign: 'center', justifyItems: 'center' }}>
            <span className="unlock__art"><ItemThumb id={card.catalogId} alt="" /></span>
            <h2 className="h3">{catalogItem(card.catalogId)?.name}</h2>
            <p className="muted" style={{ margin: 0 }}>{card.source === 'layout' ? 'Ağaç sahibinin kendi süsü.' : `${card.label} · ${open ? '1 Ocak 00:00’da açılacak bir mesajla birlikte.' : 'Mühür açıldı.'}`}</p>
            <button className="btn btn--primary" onClick={() => setCard(null)}>Tamam</button>
          </div>
        </Modal>
      )}
      {story && t && <StoryDialog viewer={viewer.current} tree={t} onClose={() => setStory(false)} />}
      {letter && (
        <Modal title="Mektup" onClose={() => setLetter(null)}>
          <Envelope open seal="✦"><span style={{ whiteSpace: 'pre-wrap' }}>{letter.content}</span></Envelope>
          <p className="muted" style={{ textAlign: 'center', marginTop: 70 }}>— {letter.anonymous ? 'Anonim' : letter.senderName} · {formatDate(letter.createdAt)}</p>
        </Modal>
      )}
    </div>
  );
}

// ── Mesaj bırakma akışı ──────────────────────────────────────────────
type Step = 'kind' | 'item' | 'write' | 'sent';

function Composer({ slug, initialKind, hidden, onPlace, onClose, onSent }: { slug: string; initialKind: 'note' | 'letter' | 'gift'; hidden: boolean; onPlace(catalogId: string, kind: 'ornament' | 'gift'): Promise<Transform | null>; onClose(): void; onSent(o: PublicOrnament): void }) {
  const { session, set } = useSession();
  const toast = useToast();
  const [step, setStep] = useState<Step>(initialKind === 'gift' ? 'item' : 'kind');
  const [kind, setKind] = useState(initialKind);
  const [itemId, setItemId] = useState(initialKind === 'gift' ? 'gift_box_ruby' : 'orn_bauble_ruby');
  const [transform, setTransform] = useState<Transform | null>(null);
  const [content, setContent] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [guestName, setGuestName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState<CatalogItem | null>(null);
  const [token, setToken] = useState('');
  const [result, setResult] = useState<{ unlockAt: string } | null>(null);
  const isGift = kind === 'gift';
  const max = kind === 'note' ? 280 : kind === 'gift' ? 500 : 2000;
  const needCaptcha = Boolean(PUBLIC.TURNSTILE_SITE_KEY && !session?.user);

  async function choose(item: CatalogItem, usable: boolean) {
    if (!usable) { setLocked(item); return; }
    setItemId(item.id);
    const tr = await onPlace(item.id, isGift ? 'gift' : 'ornament');
    setTransform(tr);
    setStep('write');
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    if (needCaptcha && !token) { setError('Lütfen robot olmadığını doğrula.'); return; }
    setBusy(true); setError('');
    try {
      const body = {
        kind, content, anonymous,
        ...(isGift ? { giftId: itemId } : {}),
        ...(!session?.user && !anonymous && guestName.trim() ? { guestName: guestName.trim() } : {}),
        ornament: { catalogId: itemId, ...(transform ? { transform } : {}) },
        ...(token ? { turnstileToken: token } : {}),
      };
      const r = await api<{ id: string; unlockAt: string; ornament: PublicOrnament }>('POST', `/trees/${slug}/messages`, body);
      setResult({ unlockAt: r.unlockAt });
      onSent(r.ornament);
      setStep('sent');
      if (session?.user) api('GET', '/session').then((s) => set(s as Parameters<typeof set>[0])).catch(() => {});
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'TREE_FULL' ? 'Bu ağaç bu sezon için doldu.' : errorText(err));
    } finally { setBusy(false); }
  }

  if (hidden) return null;
  return (
    <Modal title={isGift ? 'Hediye bırak' : 'Süs ve mektup bırak'} onClose={onClose}>
      <div className="composer">
        <ol className="composer__steps" aria-label="Adımlar">
          {(isGift ? ['Hediye', 'Kart', 'Mühür'] : ['Tür', 'Süs', 'Mektup', 'Mühür']).map((s, i) => {
            const idx = isGift ? ['item', 'write', 'sent'].indexOf(step) : ['kind', 'item', 'write', 'sent'].indexOf(step);
            return <li key={s} data-state={i < idx ? 'done' : i === idx ? 'now' : 'next'}>{s}</li>;
          })}
        </ol>
        {step === 'kind' && (
          <div className="stack">
            <h2 className="h3">Ne bırakmak istersin?</h2>
            <div className="kind-grid">
              {([['note', '✎', 'Kısa not', '280 karakter, tatlı bir dilek.'], ['letter', '✉', 'Mektup', '2000 karaktere kadar, içten bir mektup.'], ['gift', '🎁', 'Hediye', 'Ağacın dibine bir kutu ve bir kart.']] as const).map(([k, icon, title, text]) => (
                <button key={k} type="button" className="kind-card" aria-pressed={kind === k} onClick={() => { setKind(k); setItemId(k === 'gift' ? 'gift_box_ruby' : 'orn_bauble_ruby'); setStep('item'); }}>
                  <span className="kind-card__icon" aria-hidden="true">{icon}</span><b>{title}</b><small>{text}</small>
                </button>
              ))}
            </div>
            <p className="field__hint" style={{ margin: 0 }}>Her şey 1 Ocak 00:00’a kadar mühürlü kalır; ağaç sahibi bile okuyamaz.</p>
          </div>
        )}
        {step === 'item' && (
          <div className="stack">
            <div className="row between"><h2 className="h3">{isGift ? 'Bir hediye kutusu seç' : 'Ağaca asacağın süsü seç'}</h2>{!isGift && <button className="btn btn--link" onClick={() => setStep('kind')}>← Tür</button>}</div>
            <ItemGrid items={isGift ? GIFTS : ORNAMENTS} selected={itemId} onPick={(i, ok) => void choose(i, ok)} compact label={isGift ? 'Hediye kutuları' : 'Süsler'} />
            <p className="field__hint" style={{ margin: 0 }}>Seçince sahneye geçeceksin: {isGift ? 'kutuyu ağacın dibinde istediğin yere bırak.' : 'süsü istediğin dala dokunarak as.'}</p>
          </div>
        )}
        {step === 'write' && (
          <form className="stack" onSubmit={send}>
            <div className="chosen">
              <span className="chosen__art"><ItemThumb id={itemId} alt="" /></span>
              <div><b>{catalogItem(itemId)?.name}</b><small className="muted">{transform ? 'Yeri seçildi ✓' : 'Rastgele bir dala asılacak'}</small></div>
              <button type="button" className="btn btn--ghost btn--sm" onClick={async () => setTransform(await onPlace(itemId, isGift ? 'gift' : 'ornament'))}>Yerini değiştir</button>
            </div>
            {error && <div className="alert alert--error" role="alert">{error}</div>}
            {!isGift && (
              <div className="segmented" role="group" aria-label="Tür">
                <button type="button" aria-pressed={kind === 'note'} onClick={() => setKind('note')}>Kısa not</button>
                <button type="button" aria-pressed={kind === 'letter'} onClick={() => setKind('letter')}>Mektup</button>
              </div>
            )}
            <Field label={isGift ? 'Hediye kartın' : kind === 'note' ? 'Notun' : 'Mektubun'} aside={<span className="mono" style={{ fontSize: 11 }}>{content.length}/{max}</span>}>
              <textarea className="textarea" value={content} onChange={(e) => setContent(e.target.value.slice(0, max))} required placeholder={isGift ? 'Bu kutunun içinde ne var? Bir ipucu ya da kısa bir dilek…' : 'Yeni yılda ona ne söylemek istersin?'} rows={kind === 'letter' ? 9 : 5} />
            </Field>
            {!session?.user && !anonymous && <Field label="Adın (isteğe bağlı)" hint="Misafir olarak görünür."><input className="input" value={guestName} maxLength={32} onChange={(e) => setGuestName(e.target.value)} /></Field>}
            <label className="row between"><span>Anonim gönder</span><span className="switch"><input type="checkbox" checked={anonymous} onChange={(e) => setAnonymous(e.target.checked)} /><span /></span></label>
            {needCaptcha && <Turnstile onToken={setToken} />}
            <p className="field__hint" style={{ margin: 0 }}>Göndererek <Link to="/legal/community">Topluluk Kuralları</Link>’nı kabul edersin. İçerik şifreli saklanır ve 1 Ocak 00:00’a kadar açılmaz.{session?.user ? ' Gönderdiğin her mesaj sana kar tanesi kazandırır.' : ''}</p>
            <Button busy={busy} className="btn btn--gold btn--block btn--lg" type="submit" disabled={!content.trim()}>Mühürle ve {isGift ? 'bırak' : 'as'}</Button>
          </form>
        )}
        {step === 'sent' && (
          <div className="stack" style={{ textAlign: 'center' }}>
            {isGift ? <GiftBox open={false}><span /></GiftBox> : <Envelope open={false} seal="✦"> </Envelope>}
            <h2 className="h3">Mühürlendi ✦</h2>
            <p className="muted" style={{ margin: 0 }}>{isGift ? 'Hediyen ağacın dibinde.' : 'Süsün ağaçta parlıyor.'} {result ? `${formatDate(result.unlockAt)} anında açılacak` : 'Yılbaşında açılacak'} — o ana kadar kimse okuyamaz.</p>
            {!session?.user && <div className="alert alert--info"><span>Kendi ağacını kurmak ister misin? <Link to="/register">Ücretsiz hesap aç</Link>, sen de mektup topla.</span></div>}
            <div className="row" style={{ justifyContent: 'center' }}>
              <button className="btn btn--primary" onClick={onClose}>Ağaca dön</button>
              <button className="btn btn--secondary" onClick={() => { setContent(''); setTransform(null); setStep(isGift ? 'item' : 'kind'); }}>Bir tane daha</button>
            </div>
          </div>
        )}
        {locked && <UnlockDialog item={locked} onClose={() => setLocked(null)} onUnlocked={() => toast('success', 'Artık seçebilirsin.')} />}
      </div>
    </Modal>
  );
}

// Cloudflare Turnstile (yalnızca misafirler için ve anahtar tanımlıysa)
declare global { interface Window { turnstile?: { render(el: HTMLElement, opts: Record<string, unknown>): string; remove(id: string): void } } }
function Turnstile({ onToken }: { onToken(t: string): void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let id = '';
    let cancelled = false;
    const mount = () => { if (!cancelled && ref.current && window.turnstile) id = window.turnstile.render(ref.current, { sitekey: PUBLIC.TURNSTILE_SITE_KEY, theme: 'dark', language: 'tr', callback: onToken, 'expired-callback': () => onToken('') }); };
    if (window.turnstile) mount();
    else {
      let s = document.querySelector<HTMLScriptElement>('script[data-turnstile]');
      if (!s) { s = document.createElement('script'); s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'; s.async = true; s.dataset.turnstile = '1'; document.head.appendChild(s); }
      s.addEventListener('load', mount);
    }
    return () => { cancelled = true; if (id) window.turnstile?.remove(id); };
  }, [onToken]);
  return <div ref={ref} className="turnstile" />;
}

// ── Hikâye görseli ──────────────────────────────────────────────────
function StoryDialog({ viewer, tree, onClose }: { viewer: TreeViewer | null; tree: TreeDetail; onClose(): void }) {
  const [url, setUrl] = useState('');
  const [blob, setBlob] = useState<Blob | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let revoked = '';
    if (!viewer) { setError('3D sahne bu cihazda kullanılamıyor.'); return; }
    viewer.snapshot({ title: tree.title, subtitle: `${tree.stats.ornaments} süs · ${tree.stats.gifts} hediye · 1 Ocak 00:00’da açılıyor`, footer: 'Sen de bir süs bırak ✦' })
      .then((b) => { setBlob(b); revoked = URL.createObjectURL(b); setUrl(revoked); })
      .catch(() => setError('Görsel oluşturulamadı.'));
    return () => { if (revoked) URL.revokeObjectURL(revoked); };
  }, [viewer, tree]);
  async function shareFile() {
    if (!blob) return;
    const file = new File([blob], `vela-glow-tree-${tree.slug}.png`, { type: 'image/png' });
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: tree.title, url: `${location.origin}/t/${tree.slug}` }).catch(() => {});
    else { const a = document.createElement('a'); a.href = url; a.download = file.name; a.click(); }
  }
  return (
    <Modal title="Hikâye görseli" onClose={onClose}>
      <div className="stack" style={{ justifyItems: 'center', textAlign: 'center' }}>
        <h2 className="h3">Hikâyende paylaş</h2>
        {error && <div className="alert alert--error">{error}</div>}
        {!url && !error && <div className="skeleton" style={{ width: 216, height: 384 }} />}
        {url && <img src={url} alt="Ağacının dikey hikâye görseli" className="story-preview" />}
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn btn--gold" disabled={!blob} onClick={shareFile}>Paylaş / indir</button>
          <button className="btn btn--ghost" onClick={onClose}>Kapat</button>
        </div>
        <p className="field__hint" style={{ margin: 0 }}>1080×1920 PNG · Instagram, WhatsApp ve TikTok hikâyeleri için.</p>
      </div>
    </Modal>
  );
}

export { navigate };
