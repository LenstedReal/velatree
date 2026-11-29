// Arkadaşlar (istekler, liste, arkadaş ağaçları) ve herkese açık profil / davet sayfası (/u/:handle).
import { useState, type FormEvent } from 'react';
import { sceneById } from '../../../shared/catalog.ts';
import type { FriendItem } from '../../../shared/types.ts';
import { Link, api, errorText, formatDay, navigate, shareLink, useAsync, useSeason, useSession, useTitle, useToast } from '../lib/core.tsx';
import { AVATAR_EMOJI, Button, EmptyState, ErrorState, PageHead, RequireUser, TreeCard } from '../ui.tsx';
import { ItemThumb } from '../components/catalog.tsx';

export function Friends() {
  useTitle('Arkadaşlar');
  return <RequireUser><FriendsInner /></RequireUser>;
}

function FriendsInner() {
  const { session } = useSession();
  const { closed } = useSeason();
  const toast = useToast();
  const state = useAsync(() => api<{ items: FriendItem[]; handle: string }>('GET', '/friends'), []);
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState('');
  const me = session!.user!;
  const profileUrl = `${location.origin}/u/${me.handle}`;
  const incoming = state.data?.items.filter((f) => f.direction === 'incoming') ?? [];
  const outgoing = state.data?.items.filter((f) => f.direction === 'outgoing') ?? [];
  const friends = state.data?.items.filter((f) => f.status === 'accepted') ?? [];

  async function add(e: FormEvent) {
    e.preventDefault();
    const h = handle.trim().replace(/^@/, '').toLowerCase();
    if (!h) return;
    setBusy('add');
    try {
      const r = await api<{ status: string; user: { displayName: string } }>('POST', '/friends/requests', { handle: h });
      toast('success', r.status === 'accepted' ? `${r.user.displayName} ile artık arkadaşsınız ✦` : `${r.user.displayName} kişisine istek gönderildi.`);
      setHandle('');
      state.reload();
    } catch (err) { toast('error', errorText(err)); } finally { setBusy(''); }
  }
  async function respond(f: FriendItem, accept: boolean) {
    setBusy(f.id);
    try { await api('POST', `/friends/${f.id}/respond`, { accept }); toast('success', accept ? 'Arkadaşlık kabul edildi.' : 'İstek reddedildi.'); state.reload(); } catch (err) { toast('error', errorText(err)); } finally { setBusy(''); }
  }
  async function remove(f: FriendItem) {
    if (!confirm(`${f.user.displayName} arkadaş listenden çıkarılsın mı?`)) return;
    setBusy(f.id);
    try { await api('DELETE', `/friends/${f.id}`); state.reload(); } catch (err) { toast('error', errorText(err)); } finally { setBusy(''); }
  }

  return (
    <div className="page shell">
      <PageHead eyebrow="SOSYAL / ARKADAŞLAR" title="Arkadaşların" />
      <div className="grid-2" style={{ alignItems: 'start' }}>
        <section className="glass card stack">
          <h2 className="h3">Arkadaş ekle</h2>
          <form className="row" onSubmit={add}>
            <span className="input-prefix"><span aria-hidden="true">@</span><input className="input" value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="kullaniciadi" aria-label="Kullanıcı adı" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={21} /></span>
            <Button busy={busy === 'add'} type="submit" disabled={closed}>İstek gönder</Button>
          </form>
          <hr className="divider" style={{ margin: '6px 0' }} />
          <b>Davet bağlantın</b>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>Bu bağlantıyı açan herkes seni tek dokunuşla ekleyebilir. Arkadaşların, “Arkadaşlar” gizliliğindeki ağaçlarını da görür.</p>
          <div className="row"><input className="input input--copy" readOnly value={profileUrl} onFocus={(e) => e.currentTarget.select()} aria-label="Profil bağlantın" /><button className="btn btn--secondary btn--sm" onClick={async () => { const r = await shareLink(profileUrl, `${me.displayName} · Vela Glow Tree`, 'Beni Vela Glow Tree’de arkadaş olarak ekle ✦'); if (r === 'copied') toast('success', 'Kopyalandı.'); }}>Paylaş</button></div>
          <span className="field__hint">Kullanıcı adın: <b>@{me.handle}</b> · <Link to="/settings">değiştir</Link></span>
        </section>
        <section className="glass card stack">
          <h2 className="h3">İstekler</h2>
          {state.loading && <div className="skeleton" style={{ height: 120 }} />}
          {state.data && !incoming.length && !outgoing.length && <p className="muted" style={{ margin: 0 }}>Bekleyen istek yok.</p>}
          {incoming.map((f) => (
            <div key={f.id} className="person">
              <span className="avatar" aria-hidden="true">{AVATAR_EMOJI[f.user.avatar] ?? '❄️'}</span>
              <span><b><Link to={`/u/${f.user.handle}`}>{f.user.displayName}</Link></b><small className="muted">@{f.user.handle} · seni eklemek istiyor</small></span>
              <span className="row"><Button busy={busy === f.id} className="btn btn--primary btn--sm" onClick={() => respond(f, true)}>Kabul et</Button><button className="btn btn--ghost btn--sm" onClick={() => respond(f, false)}>Reddet</button></span>
            </div>
          ))}
          {outgoing.map((f) => (
            <div key={f.id} className="person">
              <span className="avatar" aria-hidden="true">{AVATAR_EMOJI[f.user.avatar] ?? '❄️'}</span>
              <span><b><Link to={`/u/${f.user.handle}`}>{f.user.displayName}</Link></b><small className="muted">@{f.user.handle} · yanıt bekleniyor</small></span>
              <button className="btn btn--ghost btn--sm" onClick={() => remove(f)}>Geri çek</button>
            </div>
          ))}
        </section>
      </div>
      <section className="section" style={{ paddingTop: 36 }}>
        <h2 className="h3" style={{ marginBottom: 14 }}>Arkadaşlar ({friends.length})</h2>
        {state.error && <ErrorState text={state.error.message} onRetry={state.reload} />}
        {state.data && !friends.length && <EmptyState icon="🕯️" title="Henüz arkadaşın yok" text="Davet bağlantını paylaş ya da kullanıcı adıyla ekle. Arkadaşlarının ağaçları burada listelenir." />}
        <div className="friend-grid">
          {friends.map((f) => (
            <article key={f.id} className="glass card stack">
              <div className="person">
                <span className="avatar" aria-hidden="true">{AVATAR_EMOJI[f.user.avatar] ?? '❄️'}</span>
                <span><b><Link to={`/u/${f.user.handle}`}>{f.user.displayName}</Link></b><small className="muted">@{f.user.handle} · {formatDay(f.since)} tarihinden beri</small></span>
                <button className="btn btn--ghost btn--sm" onClick={() => remove(f)} aria-label={`${f.user.displayName} arkadaşlıktan çıkar`}>✕</button>
              </div>
              {f.trees?.length ? (
                <div className="mini-trees">
                  {f.trees.map((t) => (
                    <Link key={t.slug} to={`/t/${t.slug}`} className="mini-tree"><span className="mini-tree__art"><ItemThumb id={t.sceneId} alt="" scene /></span><span>{t.title}<small className="muted">{sceneById(t.sceneId)?.name}</small></span></Link>
                  ))}
                </div>
              ) : <p className="muted" style={{ margin: 0, fontSize: 13 }}>Bu sezon görünür bir ağacı yok.</p>}
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

interface Profile {
  user: { id: string; handle: string; displayName: string; avatar: string };
  friendship: 'none' | 'self' | 'pending_outgoing' | 'pending_incoming' | 'friends';
  trees: Array<{ slug: string; title: string; sceneId: string; modelId: string; stats: { ornaments: number; messages: number; views: number; gifts: number } }>;
}

export function ProfilePage({ handle }: { handle: string }) {
  const { session } = useSession();
  const toast = useToast();
  const state = useAsync(() => api<Profile>('GET', `/users/by-handle/${encodeURIComponent(handle.toLowerCase())}`), [handle, session?.user?.id]);
  const [busy, setBusy] = useState(false);
  useTitle(state.data ? `${state.data.user.displayName} (@${state.data.user.handle})` : 'Profil');
  if (state.error) return <div className="page shell shell--narrow">{state.error.status === 404 ? <EmptyState icon="🔍" title="Bu kullanıcı bulunamadı" text="Kullanıcı adı değişmiş ya da hesap kapatılmış olabilir." action={<Link to="/discover" className="btn btn--primary">Keşfet</Link>} /> : <ErrorState text={state.error.message} onRetry={state.reload} />}</div>;
  const p = state.data;
  async function add() {
    if (!session?.user) { navigate(`/register?next=${encodeURIComponent(`/u/${handle}`)}`); return; }
    setBusy(true);
    try {
      if (p!.friendship === 'pending_incoming') {
        await api('POST', `/friends/${p!.user.id}/respond`, { accept: true });
        toast('success', 'Artık arkadaşsınız ✦');
      } else {
        const r = await api<{ status: string }>('POST', '/friends/requests', { handle: p!.user.handle });
        toast('success', r.status === 'accepted' ? 'Artık arkadaşsınız ✦' : 'İstek gönderildi.');
      }
      state.reload();
    } catch (e) { toast('error', errorText(e)); } finally { setBusy(false); }
  }
  return (
    <div className="page shell">
      {!p && <div className="skeleton" style={{ height: 240 }} />}
      {p && (
        <>
          <section className="profile glass">
            <span className="profile__avatar" aria-hidden="true">{AVATAR_EMOJI[p.user.avatar] ?? '❄️'}</span>
            <div className="stack" style={{ gap: 6 }}>
              <span className="eyebrow">PROFİL</span>
              <h1 className="h2">{p.user.displayName}</h1>
              <span className="muted mono">@{p.user.handle}</span>
            </div>
            <div className="row">
              {p.friendship === 'self' && <Link to="/friends" className="btn btn--secondary">Arkadaşlarım</Link>}
              {p.friendship === 'none' && <Button busy={busy} className="btn btn--gold" onClick={add}>+ Arkadaş ekle</Button>}
              {p.friendship === 'pending_outgoing' && <span className="badge badge--cyan">İstek gönderildi</span>}
              {p.friendship === 'pending_incoming' && <Button busy={busy} className="btn btn--gold" onClick={add}>İsteği kabul et</Button>}
              {p.friendship === 'friends' && <span className="badge badge--green">Arkadaşsınız ✓</span>}
            </div>
          </section>
          <section className="section" style={{ paddingTop: 28 }}>
            <h2 className="h3" style={{ marginBottom: 14 }}>Bu sezonki ağaçları</h2>
            {!p.trees.length && <EmptyState icon="🌲" title="Görünür ağaç yok" text={p.friendship === 'friends' || p.friendship === 'self' ? 'Bu sezon henüz ağaç kurulmamış.' : 'Ağaçları özel ya da yalnızca arkadaşlara açık olabilir. Arkadaş olunca “Arkadaşlar” ağaçlarını da görürsün.'} />}
            <div className="grid-auto">
              {p.trees.map((t) => <TreeCard key={t.slug} to={`/t/${t.slug}`} tree={{ id: t.slug, slug: t.slug, title: t.title, modelId: t.modelId, sceneId: t.sceneId, topperId: '', privacy: 'public', seasonId: '', stats: t.stats, createdAt: '', updatedAt: '' }} />)}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
