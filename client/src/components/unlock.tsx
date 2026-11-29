// Kilitli öğe penceresi: Deluxe'e geçiş, tekil satın alma (Dodo) ya da kar tanesiyle açma.
import { useState } from 'react';
import { formatPrice, type CatalogItem } from '../../../shared/catalog.ts';
import type { SessionPayload } from '../../../shared/types.ts';
import { Link, api, errorText, navigate, useSession, useSeason, useToast } from '../lib/core.tsx';
import { Button, Modal } from '../ui.tsx';
import { ItemThumb } from './catalog.tsx';

export function UnlockDialog({ item, onClose, onUnlocked }: { item: CatalogItem; onClose(): void; onUnlocked?(): void }) {
  const { session, set } = useSession();
  const { open, reveal } = useSeason();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [consent, setConsent] = useState(false);
  const balance = session?.user?.wallet.balance ?? 0;
  const user = session?.user;

  async function buy() {
    if (!user) { navigate(`/register?next=${encodeURIComponent(location.pathname)}`); return; }
    if (!consent) { toast('info', 'Önce dijital teslimat onayını işaretle.'); return; }
    setBusy('buy');
    try {
      const r = await api<{ checkoutUrl: string }>('POST', '/billing/checkout', { sku: item.sku, acceptDigitalDelivery: true });
      location.href = r.checkoutUrl;
    } catch (e) { toast('error', errorText(e)); setBusy(''); }
  }

  async function snow() {
    if (!user) { navigate(`/register?next=${encodeURIComponent(location.pathname)}`); return; }
    setBusy('snow');
    try {
      await api('POST', '/wallet/unlock', { itemId: item.id });
      set(await api<SessionPayload>('GET', '/session'));
      toast('success', `${item.name} artık senin ✦`);
      onUnlocked?.();
      onClose();
    } catch (e) { toast('error', errorText(e)); } finally { setBusy(''); }
  }

  return (
    <Modal title={`${item.name} kilitli`} onClose={onClose}>
      <div className="unlock">
        <div className="unlock__art"><ItemThumb id={item.id} alt={item.name} /></div>
        <span className="eyebrow eyebrow--gold">KİLİTLİ ÖĞE</span>
        <h2 className="h3">{item.name}</h2>
        <p className="muted" style={{ margin: 0 }}>{item.description}</p>
        {item.access === 'snowflakes' && (
          <div className="stack" style={{ gap: 10 }}>
            <p style={{ margin: 0 }}>Bu öğe satılmaz; <b>kar tanesiyle</b> kazanılır. Gerekli: <b className="mono">❄ {item.snowflakeCost}</b> · Bakiyen: <b className="mono">❄ {balance}</b></p>
            <Button busy={busy === 'snow'} className="btn btn--primary btn--block" disabled={!(open || reveal) || balance < (item.snowflakeCost ?? 0)} onClick={snow}>{balance < (item.snowflakeCost ?? 0) ? `${(item.snowflakeCost ?? 0) - balance} kar tanesi daha gerek` : 'Kar taneleriyle aç'}</Button>
            <Link to="/wallet" className="btn btn--ghost btn--block" onClick={onClose}>Nasıl kar tanesi kazanırım?</Link>
          </div>
        )}
        {item.access === 'purchasable' && (
          <div className="stack" style={{ gap: 10 }}>
            <label className="check"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>Dijital içeriğin hemen tanımlanmasını onaylıyorum; cayma hakkının <Link to="/legal/refunds">İade Politikası</Link>’ndaki gibi sınırlandığını biliyorum.</span></label>
            <Button busy={busy === 'buy'} className="btn btn--gold btn--block" disabled={!open || (Boolean(session) && !session?.features.billing)} onClick={buy}>Tek seferlik satın al · {formatPrice(item.priceCents ?? 149)}</Button>
            {open && session && !session.features.billing && <p className="field__hint" style={{ margin: 0 }}>Ödemeler çok yakında açılıyor.</p>}
            <Link to="/premium" className="btn btn--secondary btn--block" onClick={onClose}>Ya da Premium Deluxe ile hepsini aç</Link>
          </div>
        )}
        {item.access === 'deluxe' && (
          <div className="stack" style={{ gap: 10 }}>
            <p style={{ margin: 0 }}>Bu öğe <b>Premium Deluxe</b> koleksiyonunun parçası.</p>
            <Link to="/premium" className="btn btn--gold btn--block" onClick={onClose}>Premium Deluxe’ü incele</Link>
          </div>
        )}
        {!open && item.access === 'purchasable' && <p className="field__hint" style={{ margin: 0 }}>Satın alımlar yalnızca sezon açıkken (24 Kasım – 31 Aralık) yapılabilir.</p>}
      </div>
    </Modal>
  );
}
