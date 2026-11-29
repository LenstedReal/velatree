// Yönetim: rapor kuyruğu (yalnızca role=admin). Mühürlü mesajların içeriği burada da görünmez;
// yalnızca kilit açıldıktan sonra rapor edilen mesajların ilk 500 karakteri incelenebilir.
import { useState } from 'react';
import { Link, api, errorText, formatDate, useAsync, useSession, useTitle, useToast } from '../lib/core.tsx';
import { EmptyState, ErrorState, PageHead, RequireUser } from '../ui.tsx';

interface Report { id: string; targetType: 'message' | 'tree' | 'user'; targetId: string; reason: string; note: string | null; status: string; createdAt: string; preview: string | null }
const REASON: Record<string, string> = { spam: 'Spam', harassment: 'Taciz', hate: 'Nefret söylemi', sexual: 'Cinsel içerik', self_harm: 'Kendine zarar', personal_info: 'Kişisel bilgi', other: 'Diğer' };

export function Admin() {
  useTitle('Yönetim');
  return <RequireUser><AdminInner /></RequireUser>;
}

function AdminInner() {
  const { session } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState<'open' | 'reviewed' | 'dismissed'>('open');
  const isAdmin = session?.user?.role === 'admin';
  // Yönetici olmayanlar için istek hiç atılmaz (sunucu zaten 404 döner)
  const state = useAsync(() => (isAdmin ? api<{ items: Report[] }>('GET', `/admin/reports?status=${status}`) : Promise.resolve({ items: [] as Report[] })), [status, isAdmin]);
  if (!isAdmin) return <div className="page shell shell--narrow"><EmptyState icon="🔒" title="Bu sayfa yalnızca yöneticiler içindir" text="Yönetici hesabıyla giriş yaptığında burada şikâyetleri görebilirsin." action={<Link to="/" className="btn btn--primary">Ana sayfa</Link>} /></div>;
  async function setReport(r: Report, next: 'reviewed' | 'dismissed') {
    try { await api('PATCH', `/admin/reports/${r.id}`, { status: next }); toast('success', 'Güncellendi.'); state.reload(); } catch (e) { toast('error', errorText(e)); }
  }
  async function suspend(id: string) {
    if (!confirm('Kullanıcı askıya alınsın ve tüm oturumları kapatılsın mı?')) return;
    try { await api('POST', `/admin/users/${id}/suspend`, { suspended: true }); toast('success', 'Kullanıcı askıya alındı.'); } catch (e) { toast('error', errorText(e)); }
  }
  return (
    <div className="page shell">
      <PageHead eyebrow="YÖNETİM / RAPORLAR" title="Rapor kuyruğu">
        <div className="segmented" role="group" aria-label="Durum">{(['open', 'reviewed', 'dismissed'] as const).map((s) => <button key={s} aria-pressed={status === s} onClick={() => setStatus(s)}>{{ open: 'Açık', reviewed: 'İncelendi', dismissed: 'Reddedildi' }[s]}</button>)}</div>
      </PageHead>
      {state.error && <ErrorState text={state.error.message} onRetry={state.reload} />}
      {state.loading && <div className="skeleton" style={{ height: 300 }} />}
      {state.data && !state.data.items.length && <EmptyState icon="✓" title="Kuyruk boş" text="Bu durumda rapor yok." />}
      <div className="stack">
        {state.data?.items.map((r) => (
          <article key={r.id} className="glass card stack report">
            <div className="row between">
              <span className="row"><span className="badge badge--red">{REASON[r.reason] ?? r.reason}</span><span className="badge">{{ message: 'Mesaj', tree: 'Ağaç', user: 'Kullanıcı' }[r.targetType]}</span><small className="muted mono">{r.targetId.slice(0, 8)}…</small></span>
              <small className="muted">{formatDate(r.createdAt)}</small>
            </div>
            {r.note && <p style={{ margin: 0 }}>“{r.note}”</p>}
            {r.targetType === 'message' && <div className="report__preview">{r.preview ?? 'İçerik mühürlü (1 Ocak 00:00’dan önce kimse göremez).'}</div>}
            {status === 'open' && (
              <div className="row">
                <button className="btn btn--secondary btn--sm" onClick={() => setReport(r, 'reviewed')}>İncelendi</button>
                <button className="btn btn--ghost btn--sm" onClick={() => setReport(r, 'dismissed')}>Reddet</button>
                {r.targetType === 'user' && <button className="btn btn--danger btn--sm" onClick={() => suspend(r.targetId)}>Kullanıcıyı askıya al</button>}
              </div>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
