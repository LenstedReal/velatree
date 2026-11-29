// Bildirim ayarları: tarayıcı bildirimleri (bu cihaz) ve panodaki tek seferlik öneri kartı.
import { useEffect, useState } from 'react';
import { api, errorText, useToast } from '../lib/core.tsx';
import { Button } from '../ui.tsx';
import { disablePush, enablePush, pushState, type PushState } from '../lib/push.ts';

const TEXT: Record<PushState, string> = {
  on: 'Bu cihazda açık. Ağacına yeni bir süs ya da mektup gelince ve 1 Ocak 00:00’da mektupların açılınca haber veririz.',
  off: 'Ağacına yeni bir süs ya da mektup gelince ve 1 Ocak 00:00’da mektupların açılınca bu cihaza bildirim gönderelim.',
  denied: 'Bu tarayıcıda bildirimlere izin verilmemiş. Adres çubuğundaki simgeden (Site ayarları → Bildirimler) izin verip sayfayı yenileyebilirsin.',
  'ios-install': 'iPhone ve iPad’de bildirimler için siteyi ana ekrana ekle: Paylaş → Ana Ekrana Ekle. Sonra Vela Glow simgesinden açıp buradan bildirimleri aç.',
  unsupported: 'Bu tarayıcı bildirimleri desteklemiyor. Chrome, Edge, Firefox ya da Safari’nin güncel sürümünü deneyebilirsin.',
};

function usePushState() {
  const [state, setState] = useState<PushState | null>(null);
  useEffect(() => {
    let alive = true;
    pushState().then((s) => { if (alive) setState(s); }).catch(() => { if (alive) setState('unsupported'); });
    return () => { alive = false; };
  }, []);
  return [state, setState] as const;
}

export function PushSettings() {
  const toast = useToast();
  const [state, setState] = usePushState();
  const [busy, setBusy] = useState('');
  if (!state) return null;
  const run = async (key: string, fn: () => Promise<void>) => { setBusy(key); try { await fn(); } catch (e) { toast('error', errorText(e)); } finally { setBusy(''); } };
  const turnOn = () => run('on', async () => {
    const s = await enablePush();
    setState(s);
    if (s === 'on') toast('success', 'Bildirimler açıldı ✦');
  });
  return (
    <div className="stack" style={{ gap: 10 }}>
      <div className="row between"><b>Tarayıcı bildirimleri</b>{state === 'on' && <span className="badge badge--green">Açık</span>}</div>
      <p className="muted" style={{ margin: 0, fontSize: 13.5 }}>{TEXT[state]}</p>
      {state === 'off' && <Button busy={busy === 'on'} className="btn btn--secondary" style={{ justifySelf: 'start' }} onClick={turnOn}>🔔 Bildirimleri aç</Button>}
      {state === 'on' && (
        <div className="row">
          <Button busy={busy === 'test'} className="btn btn--secondary btn--sm" onClick={() => run('test', async () => { await api('POST', '/push/test', {}); toast('success', 'Deneme bildirimi gönderildi.'); })}>Deneme bildirimi gönder</Button>
          <Button busy={busy === 'off'} className="btn btn--ghost btn--sm" onClick={() => run('off', async () => { await disablePush(); setState('off'); })}>Bu cihazda kapat</Button>
        </div>
      )}
    </div>
  );
}

const ASKED = 'vgt.push-ask';

/** Panoda bir kez: "Ağacına süs asılınca haber verelim mi?" (izin yalnızca düğmeye basınca istenir). */
export function PushSuggestion() {
  const toast = useToast();
  const [state, setState] = usePushState();
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(ASKED) === 'no'; } catch { return false; } });
  if (hidden || state !== 'off') return null;
  const later = () => { try { localStorage.setItem(ASKED, 'no'); } catch { /* gizli mod */ } setHidden(true); };
  return (
    <div className="glass push-ask" role="region" aria-label="Bildirim önerisi">
      <span className="push-ask__icon" aria-hidden="true">🔔</span>
      <div className="push-ask__text"><b>Ağacına süs asılınca haber verelim mi?</b><span className="muted">Yeni mektuplar ve 1 Ocak 00:00 için bu cihaza bildirim gönderelim.</span></div>
      <div className="row push-ask__actions">
        <Button busy={busy} className="btn btn--gold btn--sm" onClick={async () => { setBusy(true); try { const s = await enablePush(); setState(s); if (s === 'on') toast('success', 'Bildirimler açıldı ✦'); else later(); } catch (e) { toast('error', errorText(e)); } finally { setBusy(false); } }}>Bildirimleri aç</Button>
        <button className="btn btn--ghost btn--sm" onClick={later}>Şimdi değil</button>
      </div>
    </div>
  );
}
