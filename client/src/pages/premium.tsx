import { useEffect, useState } from 'react';
import { ALL_ITEMS, PLANS, formatPrice, type CatalogItem } from '../../../shared/catalog.ts';
import { Link, api, errorText, navigate, useSeason, useSession, useTitle, useToast } from '../lib/core.tsx';
import { Button, EmptyState } from '../ui.tsx';
import { ItemThumb } from '../components/catalog.tsx';

const KIND_LABEL: Record<CatalogItem['kind'], string> = { tree: 'Ağaç', scene: 'Sahne', topper: 'Tepe süsü', ornament: 'Süs', gift: 'Hediye', skirt: 'Etek', lights: 'Işıklar', garland: 'Süsleme' };

export function Premium() {
  useTitle('Premium');
  const { session } = useSession();
  const { open } = useSeason();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [consent, setConsent] = useState(false);
  const cancelled = new URLSearchParams(location.search).has('cancelled');
  const access = session?.access;
  const purchasable = ALL_ITEMS.filter((i) => i.access === 'purchasable');
  const deluxeOnly = ALL_ITEMS.filter((i) => i.access === 'deluxe');
  // Satın alma yalnızca sezon açıkken ve ödeme altyapısı bağlıyken yapılabilir; değilse düğmeler baştan kapalı
  const closedReason = !open ? 'Satın alımlar sezon açıkken (24 Kasım – 31 Aralık) yapılabilir.' : session && !session.features.billing ? 'Ödemeler çok yakında açılıyor.' : '';

  async function buy(sku: string) {
    if (closedReason) { toast('info', closedReason); return; }
    if (!session?.user) { navigate(`/register?next=${encodeURIComponent('/premium')}`); return; }
    if (!consent) { toast('info', 'Devam etmeden önce dijital teslimat onay kutusunu işaretle.'); document.getElementById('consent-box')?.focus(); return; }
    setBusy(sku);
    try {
      const r = await api<{ checkoutUrl: string }>('POST', '/billing/checkout', { sku, acceptDigitalDelivery: true });
      location.href = r.checkoutUrl;
    } catch (e) { toast('error', errorText(e)); setBusy(''); }
  }

  // İptal, plan değişikliği ve faturalar Dodo'nun müşteri portalında
  async function manage() {
    setBusy('portal');
    try {
      const r = await api<{ url: string }>('POST', '/billing/portal', {});
      location.href = r.url;
    } catch (e) { toast('error', errorText(e)); setBusy(''); }
  }

  const owned = (i: CatalogItem) => Boolean(access?.deluxe || (i.sku && access?.items.includes(i.sku)));
  return (
    <div className="page shell">
      {cancelled && <div className="alert alert--info" style={{ marginBottom: 18 }}>Ödeme iptal edildi; hesabından ücret alınmadı.</div>}
      <div style={{ textAlign: 'center', display: 'grid', gap: 14, justifyItems: 'center', marginBottom: 36 }}>
        <span className="eyebrow eyebrow--gold">PREMIUM</span>
        <h1 className="h1" style={{ fontSize: 'clamp(38px, 6vw, 64px)' }}>Işığın en <em className="text-gold display">parlak</em> hali.</h1>
        <p className="lead" style={{ maxWidth: 640, margin: 0 }}>Premium Deluxe sitedeki her şeyi açar. Ya da yalnızca gönlünü kaptırdığın tek bir premium ağaç veya süsü al — bir kez öde, hep senin olsun.</p>
        {access?.deluxe && (
          <div className="row" style={{ gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <span className="badge badge--gold">Premium Deluxe aktif ✦</span>
            <Button busy={busy === 'portal'} className="btn btn--secondary btn--sm" onClick={manage}>Aboneliği yönet / iptal et</Button>
          </div>
        )}
        {closedReason && !access?.deluxe && <div className="alert alert--info" role="status">{closedReason}</div>}
      </div>

      <div className="grid-2" style={{ maxWidth: 880, margin: '0 auto' }}>
        {PLANS.map((p) => (
          <article key={p.id} className={`plan glass ${p.badge ? 'card--gold' : ''}`}>
            <div className="row between"><h2 className="h3">{p.name}</h2>{p.badge && <span className="badge badge--gold">{p.badge}</span>}</div>
            <div className="plan__price"><b>{formatPrice(p.priceCents)}</b><span className="muted">/ {p.interval === 'month' ? 'ay' : 'yıl'}</span></div>
            <ul>{p.perks.map((x) => <li key={x}>{x}</li>)}</ul>
            <Button busy={busy === p.id} className={`btn ${p.badge ? 'btn--gold' : 'btn--primary'} btn--block btn--lg`} disabled={access?.deluxe || Boolean(closedReason)} onClick={() => buy(p.id)}>{access?.deluxe ? 'Zaten aktif' : closedReason ? 'Şu an kapalı' : 'Deluxe’e geç'}</Button>
            <span className="muted" style={{ fontSize: 12 }}>İstediğin an iptal et; erişimin dönem sonuna kadar sürer.</span>
          </article>
        ))}
      </div>

      <label className="check glass" style={{ maxWidth: 880, margin: '18px auto 0', padding: 16 }}>
        <input id="consent-box" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
        <span>Dijital içeriğin satın alma sonrası <b>hemen</b> hesabıma tanımlanmasını onaylıyorum; bu nedenle cayma hakkının <Link to="/legal/refunds">İade ve İptal Politikası</Link>’nda belirtilen şekilde sınırlandığını biliyorum.</span>
      </label>

      <section className="section">
        <div className="section-head"><div><span className="eyebrow">TEK TEK PREMIUM</span><h2 className="h2" style={{ marginTop: 12 }}>Yalnızca birini mi istiyorsun?</h2></div><p>Bu ürünler bir kez satın alınır ve hesabında kalır. Premium Deluxe hepsini zaten kapsar.</p></div>
        <div className="grid-auto product-grid">
          {purchasable.map((i) => (
            <article key={i.id} className="glass card card--hover product" data-owned={owned(i)}>
              <div className={`product__media ${i.kind === 'scene' ? 'product__media--scene' : ''}`}>
                <ItemThumb id={i.id} alt={`${i.name} önizlemesi`} scene={i.kind === 'scene'} size={256} />
                <span className="badge badge--purple product__kind">{KIND_LABEL[i.kind]}</span>
              </div>
              <div className="stack product__body">
                <span className="swatches" aria-hidden="true">{i.palette.map((c) => <i key={c} style={{ background: c }} />)}</span>
                <h3 className="h3">{i.name}</h3>
                <p className="muted product__desc">{i.description}</p>
                <div className="row between product__buy"><b className="mono">{formatPrice(i.priceCents ?? 0)}</b><Button busy={busy === i.sku} className="btn btn--secondary btn--sm" disabled={owned(i) || Boolean(closedReason)} onClick={() => buy(i.sku as string)}>{owned(i) ? 'Sende ✓' : 'Satın al'}</Button></div>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="section" style={{ paddingTop: 0 }}>
        <div className="section-head"><div><span className="eyebrow eyebrow--gold">YALNIZCA DELUXE</span><h2 className="h2" style={{ marginTop: 12 }}>Deluxe koleksiyonu</h2></div></div>
        <div className="deluxe-grid">
          {deluxeOnly.map((i) => (
            <figure key={i.id} className={`deluxe-tile glass ${i.kind === 'scene' ? 'deluxe-tile--scene' : ''}`}>
              <ItemThumb id={i.id} alt="" scene={i.kind === 'scene'} size={160} />
              <figcaption><b>{i.name}</b><small className="muted">{KIND_LABEL[i.kind]}</small></figcaption>
            </figure>
          ))}
        </div>
      </section>
      <p className="muted" style={{ fontSize: 12.5, textAlign: 'center', maxWidth: 720, margin: '0 auto' }}>Fiyatlar ABD doları cinsindendir; vergiler ve yerel para birimi ödeme sayfasında hesaplanır. Ödemeler, yetkili satıcı (Merchant of Record) olarak ödeme sağlayıcımız tarafından işlenir; kart bilgilerin bize ulaşmaz.</p>
    </div>
  );
}

export function BillingReturn() {
  useTitle('Ödeme');
  const { refresh, session } = useSession();
  const params = new URLSearchParams(location.search);
  const status = params.get('status') ?? 'succeeded';
  const sku = params.get('sku') ?? '';
  const [tries, setTries] = useState(0);
  const active = sku.startsWith('deluxe') ? session?.access.deluxe : session?.access.items.includes(sku);
  useEffect(() => {
    if (status === 'failed' || active || tries > 10) return;
    const t = setTimeout(async () => { await refresh().catch(() => {}); setTries((n) => n + 1); }, 2000); // webhook gecikmesi için kısa yoklama
    return () => clearTimeout(t);
  }, [tries, active, status, refresh]);
  if (status === 'failed') return <div className="page shell shell--narrow"><EmptyState icon="⚠️" title="Ödeme tamamlanamadı" text="Kartından ücret alınmadı. Tekrar deneyebilir ya da farklı bir yöntem seçebilirsin." action={<Link to="/premium" className="btn btn--primary">Premium’a dön</Link>} /></div>;
  return (
    <div className="page shell shell--narrow">
      {active ? <EmptyState icon="✨" title="Hepsi senin!" text="Satın alımın hesabına tanımlandı. Ağacına dön ve ışığını göster." action={<Link to="/dashboard" className="btn btn--gold">Ağaçlarıma git</Link>} />
        : tries > 10 ? <EmptyState icon="⏳" title="Ödemen alındı, onay bekleniyor" text="Ödeme sağlayıcısından onay birkaç dakika sürebilir. Bu sayfayı kapatabilirsin; Premium otomatik açılacak. Sorun olursa destek ekibine yaz." action={<Link to="/dashboard" className="btn btn--primary">Panele git</Link>} />
        : <EmptyState icon="🔄" title="Ödemen onaylanıyor…" text="Ödeme sağlayıcısından onay bekleniyor. Bu genellikle birkaç saniye sürer." />}
      <p className="muted mono" style={{ fontSize: 10, textAlign: 'center', marginTop: 12 }}>{session?.user?.email}</p>
    </div>
  );
}
