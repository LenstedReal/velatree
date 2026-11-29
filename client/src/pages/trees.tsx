// Panel (ağaçlarım), yeni ağaç (canlı 3D önizleme), gelen kutusu (mektup + hediye açılışı) ve
// gönderdiklerim.
import { useMemo, useState, type FormEvent } from 'react';
import { GIFTS, SCENES, TOPPERS, TREES, WALLET_RULES, catalogItem, sceneById, type CatalogItem } from '../../../shared/catalog.ts';
import type { CharacterInfo, MessageDetail, MessageListItem, Paged, Privacy, SentItem, TreeDetail, TreeSummary, WalletInfo } from '../../../shared/types.ts';
import { ApiError, Link, api, errorText, formatDate, formatShort, navigate, serverNow, useAsync, useSeason, useSession, useTitle, useToast } from '../lib/core.tsx';
import { Button, Countdown, EmptyState, Envelope, ErrorState, Field, GiftBox, Modal, PageHead, RequireUser, TreeCard } from '../ui.tsx';
import { VerifyBanner } from './account.tsx';
import { TreeStage } from '../components/stage.tsx';
import { ItemGrid, ItemThumb } from '../components/catalog.tsx';
import { UnlockDialog } from '../components/unlock.tsx';
import { PRIVACY } from './editor.tsx';
import { PushSuggestion } from '../components/notifications.tsx';
import type { ViewerState } from '../engine/viewer.ts';

export function Dashboard() {
  useTitle('Ağaçlarım');
  return <RequireUser><DashboardInner /></RequireUser>;
}

function DashboardInner() {
  const { session } = useSession();
  const { open, reveal, season } = useSeason();
  const state = useAsync(() => api<{ items: TreeSummary[] }>('GET', '/trees/mine'), []);
  const wallet = useAsync(() => api<WalletInfo>('GET', '/wallet'), []);
  const character = useAsync(() => api<CharacterInfo>('GET', '/character'), []);
  const current = state.data?.items.filter((t) => t.seasonId === season?.id) ?? [];
  const archive = state.data?.items.filter((t) => t.seasonId !== season?.id) ?? [];
  return (
    <div className="page shell">
      <VerifyBanner />
      {session?.features.push && current.length > 0 && <PushSuggestion />}
      <PageHead eyebrow="PANEL / AĞAÇLARIM" title={<>Merhaba {session?.user?.displayName} ✦</>}>
        {season && open && <Countdown target={season.unlockAt} />}
        {open && <Link to="/trees/new" className="btn btn--gold">+ Yeni ağaç</Link>}
      </PageHead>
      <div className="dash-strip">
        <Link to="/wallet" className="glass dash-tile">
          <span className="eyebrow">KAR TANELERİ</span>
          <b className="dash-tile__big mono">❄ {wallet.data?.balance ?? session?.user?.wallet.balance ?? 0}</b>
          <small className="muted">{wallet.data?.dailyClaimed ? 'Bugünün hediyesi alındı' : 'Günlük hediyen seni bekliyor →'}</small>
        </Link>
        <Link to="/piril" className="glass dash-tile">
          <span className="eyebrow">PIRIL</span>
          <b className="dash-tile__big">Aşama {character.data?.stage ?? 0}<small className="muted"> / 4</small></b>
          <span className="meter"><i style={{ width: `${character.data ? Math.min(100, (character.data.progress / (character.data.nextAt ?? Math.max(1, character.data.progress))) * 100) : 0}%` }} /></span>
          <small className="muted">{character.data?.nextAt ? `${character.data.nextAt - character.data.progress} mektup sonra büyüyor` : 'Sezonun yıldızı!'}</small>
        </Link>
        <Link to="/sent" className="glass dash-tile">
          <span className="eyebrow">GÖNDERDİKLERİM</span>
          <b className="dash-tile__big">✉</b>
          <small className="muted">Bıraktığın süs ve mektupların listesi</small>
        </Link>
        <Link to="/friends" className="glass dash-tile">
          <span className="eyebrow">ARKADAŞLAR</span>
          <b className="dash-tile__big">@{session?.user?.handle}</b>
          <small className="muted">Profil bağlantını paylaş, arkadaş ekle</small>
        </Link>
      </div>
      {reveal && <div className="alert alert--success" style={{ margin: '18px 0' }}>Mühürler açıldı ✦ Ağaçlarının gelen kutusundan tüm mektuplarını ve hediyelerini açabilirsin.</div>}
      {state.error && <ErrorState text={state.error.message} onRetry={state.reload} />}
      {state.loading && <div className="grid-auto" style={{ marginTop: 24 }}>{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 300 }} />)}</div>}
      {state.data && !current.length && (
        <div style={{ marginTop: 24 }}>
          <EmptyState icon="🌲" title={open ? 'İlk ağacın seni bekliyor' : 'Bu sezon ağacın yok'} text={open ? 'Bir model, sahne ve tepe süsü seç; bağlantını paylaş ve süslerin gelmesini izle.' : 'Yeni ağaçlar 24 Kasım’da yeniden kurulabilir.'} action={open ? <Link to="/trees/new" className="btn btn--gold">Ağacını kur</Link> : undefined} />
        </div>
      )}
      {current.length > 0 && (
        <section style={{ marginTop: 28 }}>
          <p className="muted mono" style={{ fontSize: 11, letterSpacing: '.1em' }}>BU SEZON · {current.length} / {session?.limits.trees} AĞAÇ</p>
          <div className="grid-auto">{current.map((t) => <TreeCard key={t.id} tree={t} to={`/t/${t.slug}`} extra={<span className="badge">{PRIVACY[t.privacy].label}</span>} />)}</div>
        </section>
      )}
      {archive.length > 0 && (
        <section style={{ marginTop: 36 }}>
          <p className="muted mono" style={{ fontSize: 11, letterSpacing: '.1em' }}>ARŞİV · GEÇMİŞ SEZONLAR</p>
          <div className="grid-auto">{archive.map((t) => <TreeCard key={t.id} tree={t} to={`/t/${t.slug}`} extra={<span className="badge">Sezon {t.seasonId}</span>} />)}</div>
        </section>
      )}
    </div>
  );
}

export function CreateTree() {
  useTitle('Yeni ağaç');
  return <RequireUser><CreateInner /></RequireUser>;
}

function CreateInner() {
  const { session } = useSession();
  const { open } = useSeason();
  const [title, setTitle] = useState(`${session!.user!.displayName}’in ağacı`.slice(0, 48));
  const [modelId, setModel] = useState('tree_nordic_fir');
  const [sceneId, setScene] = useState('aurora');
  const [topperId, setTopper] = useState('topper_star_classic');
  const [privacy, setPrivacy] = useState<Privacy>('unlisted');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [locked, setLocked] = useState<CatalogItem | null>(null);
  const welcome = new URLSearchParams(location.search).has('welcome');
  const preview = useMemo<ViewerState>(() => ({ modelId, sceneId, topperId, items: [{ uid: 'p-lights', catalogId: 'lights_warm', kind: 'lights', transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: 1 }, source: 'layout' }], characterStage: 0 }), [modelId, sceneId, topperId]);

  const pick = (apply: (id: string) => void) => (item: CatalogItem, ok: boolean) => { if (!ok) { setLocked(item); return; } apply(item.id); };
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const r = await api<{ tree: TreeDetail }>('POST', '/trees', { title, modelId, sceneId, topperId, privacy, allowMessages: true, allowOrnaments: true });
      navigate(`/t/${r.tree.slug}/edit?new=1`);
    } catch (err) {
      setError(err instanceof ApiError && err.code === 'TREE_LIMIT' ? err.message : errorText(err));
    } finally { setBusy(false); }
  }
  if (!open) return <div className="page shell shell--narrow"><EmptyState icon="🌙" title="Yeni ağaç dönemi kapandı" text="Yeni ağaçlar sezon açıkken (24 Kasım – 31 Aralık) kurulabilir. Mevcut ağaçlarının mektuplarını okumaya devam edebilirsin." action={<Link to="/dashboard" className="btn btn--primary">Ağaçlarıma dön</Link>} /></div>;
  return (
    <form className="page shell" onSubmit={submit}>
      {welcome && <div className="alert alert--info" style={{ marginBottom: 18 }}>{session!.user!.emailVerified
        ? `Hoş geldin! İlk ağacını kur — ilk ağacın sana ${WALLET_RULES.firstTree} kar tanesi kazandırır.`
        : `Hoş geldin! Doğrulama bağlantısını e-postana gönderdik. Bu arada ilk ağacını kurabilirsin — ilk ağacın sana ${WALLET_RULES.firstTree} kar tanesi kazandırır.`}</div>}
      <PageHead eyebrow="AĞAÇ / YENİ" title="Ağacını kur"><Button busy={busy} className="btn btn--gold btn--lg" type="submit">Ağacı oluştur ve süsle →</Button></PageHead>
      {error && <div className="alert alert--error" style={{ marginBottom: 18 }}>{error} {error.includes('Premium') && <Link to="/premium">Premium’a bak</Link>}</div>}
      <div className="create">
        <div className="create__preview glass">
          <TreeStage state={preview} label="Ağaç önizlemesi" intro={false} className="stage--preview" />
          <div className="create__caption"><b>{title || 'Ağacın'}</b><span className="muted">{sceneById(sceneId)?.theme.mood}</span></div>
        </div>
        <div className="stack" style={{ gap: 18 }}>
          <section className="glass card stack"><Field label="Ağacının adı" hint="Ziyaretçiler bu adı görür."><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={48} required /></Field></section>
          <section className="glass card stack"><h2 className="h3">Ağaç</h2><ItemGrid items={TREES} selected={modelId} onPick={pick(setModel)} compact label="Ağaç modelleri" /></section>
          <section className="glass card stack"><h2 className="h3">Sahne</h2><ItemGrid items={SCENES} selected={sceneId} onPick={pick(setScene)} compact scene label="Sahneler" /></section>
          <section className="glass card stack"><h2 className="h3">Tepe süsü</h2><ItemGrid items={TOPPERS} selected={topperId} onPick={pick(setTopper)} compact label="Tepe süsleri" /></section>
          <section className="glass card stack">
            <h2 className="h3">Gizlilik</h2>
            <div className="segmented segmented--wrap" role="group" aria-label="Gizlilik">{(Object.keys(PRIVACY) as Privacy[]).map((p) => <button key={p} type="button" aria-pressed={privacy === p} onClick={() => setPrivacy(p)}>{PRIVACY[p].label}</button>)}</div>
            <span className="field__hint">{PRIVACY[privacy].hint}{privacy === 'public' && !session!.user!.emailVerified ? ' Herkese açmak için e-postanı doğrulamalısın.' : ''}</span>
          </section>
        </div>
      </div>
      {locked && <UnlockDialog item={locked} onClose={() => setLocked(null)} />}
    </form>
  );
}

// ── Gelen kutusu ──────────────────────────────────────────────────────
type InboxPage = Paged<MessageListItem> & { unlockAt: string };
type Filter = 'all' | 'note' | 'letter' | 'gift';

export function Inbox({ slug }: { slug: string }) {
  useTitle('Mektuplarım');
  return <RequireUser><InboxInner slug={slug} /></RequireUser>;
}

function InboxInner({ slug }: { slug: string }) {
  const toast = useToast();
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState<Filter>('all');
  const state = useAsync(() => api<InboxPage>('GET', `/trees/${slug}/messages?page=${page}${filter !== 'all' ? `&kind=${filter}` : ''}`), [slug, page, filter]);
  const [open, setOpen] = useState<MessageDetail | null>(null);
  const [opening, setOpening] = useState(false);
  async function read(m: MessageListItem) {
    if (m.locked) { toast('info', `Bu ${m.kind === 'gift' ? 'hediye' : 'mektup'} ${formatDate(m.unlockAt)} anında açılacak.`); return; }
    try { setOpen(await api<MessageDetail>('GET', `/messages/${m.id}`)); setTimeout(() => setOpening(true), 120); } catch (e) { toast('error', errorText(e)); }
  }
  async function act(m: MessageListItem, action: 'hide' | 'show' | 'delete' | 'block' | 'report') {
    try {
      if (action === 'delete') { if (!confirm('Bu mesaj kalıcı olarak silinsin mi?')) return; await api('DELETE', `/messages/${m.id}`); }
      if (action === 'hide' || action === 'show') await api('PATCH', `/messages/${m.id}`, { status: action === 'hide' ? 'hidden' : 'visible' });
      if (action === 'block') await api('POST', '/blocks', { messageId: m.id });
      if (action === 'report') await api('POST', '/reports', { targetType: 'message', targetId: m.id, reason: 'harassment' });
      toast('success', { hide: 'Süs ağaçtan gizlendi.', show: 'Süs yeniden görünür.', delete: 'Mesaj silindi.', block: 'Gönderen engellendi.', report: 'Bildirimin alındı; ekibimiz inceleyecek.' }[action]);
      state.reload();
    } catch (e) { toast('error', errorText(e)); }
  }
  const locked = state.data ? serverNow() < Date.parse(state.data.unlockAt) : true;
  const gift = open?.kind === 'gift' ? catalogItem(open.giftId ?? '') : null;
  return (
    <div className="page shell shell--narrow">
      <PageHead eyebrow="GELEN KUTUSU" gold title="Mektupların"><Link to={`/t/${slug}`} className="btn btn--secondary">← Ağaca dön</Link></PageHead>
      {state.data && locked && <div className="alert alert--info" style={{ marginBottom: 16, flexWrap: 'wrap' }}><span>Mektuplar ve hediyeler mühürlü. Kimin gönderdiğini görebilirsin; içerikler 1 Ocak 00:00’da açılacak.</span><span style={{ marginLeft: 'auto' }}><Countdown target={state.data.unlockAt} /></span></div>}
      <div className="segmented" role="group" aria-label="Filtre" style={{ marginBottom: 14 }}>
        {([['all', 'Tümü'], ['note', 'Notlar'], ['letter', 'Mektuplar'], ['gift', 'Hediyeler']] as Array<[Filter, string]>).map(([k, l]) => <button key={k} aria-pressed={filter === k} onClick={() => { setFilter(k); setPage(1); }}>{l}</button>)}
      </div>
      {state.error && <ErrorState text={state.error.message} onRetry={state.reload} />}
      {state.loading && <div className="skeleton" style={{ height: 420 }} />}
      {state.data && !state.data.total && <EmptyState icon="✉️" title="Henüz bir şey yok" text="Bağlantını paylaştıkça süsler, mektuplar ve hediyeler gelmeye başlayacak." action={<Link to={`/t/${slug}`} className="btn btn--gold">Ağacı paylaş</Link>} />}
      {state.data && state.data.total > 0 && (
        <div className="glass">
          {state.data.items.map((m) => (
            <div key={m.id} className="letter-row" data-unread={!m.locked && !m.read}>
              <span className="letter-row__icon" aria-hidden="true">{m.kind === 'gift' ? '🎁' : m.locked ? '🔒' : m.read ? '📖' : '✉️'}</span>
              <button className="btn btn--link letter-row__main" onClick={() => read(m)}>
                <b>{m.anonymous ? 'Anonim' : m.senderName}{m.guest && !m.anonymous ? ' · misafir' : ''}</b>
                <small>{m.kind === 'letter' ? 'Mektup' : m.kind === 'gift' ? `Hediye · ${catalogItem(m.giftId ?? '')?.name ?? ''}` : 'Not'} · {formatShort(m.createdAt)} · {catalogItem(m.ornamentId)?.name}{m.status === 'hidden' ? ' · gizli' : ''}</small>
              </button>
              <details className="menu">
                <summary className="btn btn--ghost btn--sm" aria-label="İşlemler">•••</summary>
                <div className="menu__list glass">
                  <button className="btn btn--ghost btn--sm" onClick={() => act(m, m.status === 'hidden' ? 'show' : 'hide')}>{m.status === 'hidden' ? 'Ağaçta göster' : 'Ağaçtan gizle'}</button>
                  <button className="btn btn--ghost btn--sm" onClick={() => act(m, 'block')}>Göndereni engelle</button>
                  <button className="btn btn--ghost btn--sm" onClick={() => act(m, 'report')}>Raporla</button>
                  <button className="btn btn--danger btn--sm" onClick={() => act(m, 'delete')}>Kalıcı sil</button>
                </div>
              </details>
            </div>
          ))}
        </div>
      )}
      {state.data && state.data.pages > 1 && (
        <div className="pager"><button className="btn btn--ghost btn--sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Önceki</button><span>{page} / {state.data.pages}</span><button className="btn btn--ghost btn--sm" disabled={page >= state.data.pages} onClick={() => setPage((p) => p + 1)}>Sonraki →</button></div>
      )}
      {open && (
        <Modal title={open.kind === 'gift' ? 'Hediye' : 'Mektup'} onClose={() => { setOpen(null); setOpening(false); state.reload(); }}>
          {open.kind === 'gift' ? (
            <GiftBox open={opening} color={gift?.palette[0]} ribbon={gift?.palette[1]}>
              <span className="giftbox__from">{open.anonymous ? 'Anonim' : open.senderName}’dan</span>
              <span style={{ whiteSpace: 'pre-wrap' }}>{open.content}</span>
            </GiftBox>
          ) : (
            <Envelope open={opening} seal="✦"><span style={{ whiteSpace: 'pre-wrap' }}>{open.content}</span></Envelope>
          )}
          <p className="muted" style={{ textAlign: 'center', marginTop: open.kind === 'gift' ? 20 : 70 }}>— {open.anonymous ? 'Anonim' : open.senderName} · {formatDate(open.createdAt)}</p>
        </Modal>
      )}
    </div>
  );
}

// ── Gönderdiklerim ───────────────────────────────────────────────────
export function Sent() {
  useTitle('Gönderdiklerim');
  return <RequireUser><SentInner /></RequireUser>;
}

function SentInner() {
  const [page, setPage] = useState(1);
  const state = useAsync(() => api<Paged<SentItem>>('GET', `/messages/sent?page=${page}`), [page]);
  return (
    <div className="page shell shell--narrow">
      <PageHead eyebrow="GÖNDERDİKLERİM" title="Bıraktığın süsler" />
      <p className="muted" style={{ marginTop: -10 }}>Gönderdiğin mesajların içeriğini burada göstermeyiz: mühür, alıcı açana kadar herkes için kapalıdır — senin için de.</p>
      {state.error && <ErrorState text={state.error.message} onRetry={state.reload} />}
      {state.loading && <div className="skeleton" style={{ height: 320 }} />}
      {state.data && !state.data.total && <EmptyState icon="🕊️" title="Henüz kimseye süs bırakmadın" text="Arkadaşlarının ağaçlarını Keşfet’te ya da profillerinde bulabilirsin." action={<Link to="/discover" className="btn btn--primary">Keşfet</Link>} />}
      {state.data && state.data.total > 0 && (
        <div className="glass">
          {state.data.items.map((m) => (
            <div key={m.id} className="letter-row">
              <span className="letter-row__icon" aria-hidden="true">{m.kind === 'gift' ? '🎁' : m.kind === 'letter' ? '✉️' : '✎'}</span>
              <span><b>{m.tree ? <Link to={`/t/${m.tree.slug}`}>{m.tree.title}</Link> : 'Silinmiş ağaç'}</b><small>{m.kind === 'gift' ? `Hediye · ${catalogItem(m.giftId ?? '')?.name ?? ''}` : m.kind === 'letter' ? 'Mektup' : 'Not'} · {formatShort(m.createdAt)}</small></span>
              <span className="badge">{serverNow() < Date.parse(m.unlockAt) ? 'Mühürlü' : 'Açıldı'}</span>
            </div>
          ))}
        </div>
      )}
      {state.data && state.data.pages > 1 && <div className="pager"><button className="btn btn--ghost btn--sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Önceki</button><span>{page} / {state.data.pages}</span><button className="btn btn--ghost btn--sm" disabled={page >= state.data.pages} onClick={() => setPage((p) => p + 1)}>Sonraki →</button></div>}
    </div>
  );
}


