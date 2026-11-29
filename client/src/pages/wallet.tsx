// Kar Tanesi cüzdanı (yalnızca kazanılır, satılmaz) ve sezon karakteri Pırıl (3D, aşamalı aksesuarlar).
import { useMemo, useState } from 'react';
import { ALL_ITEMS, CHARACTER, WALLET_RULES, type CatalogItem } from '../../../shared/catalog.ts';
import type { CharacterInfo, SessionPayload, WalletInfo } from '../../../shared/types.ts';
import { Link, api, errorText, formatShort, useAsync, useSeason, useSession, useTitle, useToast } from '../lib/core.tsx';
import { Button, ErrorState, PageHead, RequireUser } from '../ui.tsx';
import { ItemThumb, useAccess } from '../components/catalog.tsx';
import { UnlockDialog } from '../components/unlock.tsx';
import { TreeStage } from '../components/stage.tsx';
import type { ViewerState } from '../engine/viewer.ts';

const TX_LABEL: Record<string, string> = { daily: 'Günlük hediye', first_tree: 'İlk ağaç', message_sent: 'Mesaj bıraktın', message_received: 'Mesaj aldın', character: 'Pırıl ödülü', unlock: 'Öğe açıldı' };

export function Wallet() {
  useTitle('Kar taneleri');
  return <RequireUser><WalletInner /></RequireUser>;
}

function WalletInner() {
  const { set } = useSession();
  const { closed } = useSeason();
  const toast = useToast();
  const usable = useAccess();
  const state = useAsync(() => api<WalletInfo>('GET', '/wallet'), []);
  const [busy, setBusy] = useState(false);
  const [unlock, setUnlock] = useState<CatalogItem | null>(null);
  const earnable = ALL_ITEMS.filter((i) => i.access === 'snowflakes');
  async function daily() {
    setBusy(true);
    try {
      const r = await api<{ awarded: number; balance: number }>('POST', '/wallet/daily', {});
      toast('success', `+${r.awarded} kar tanesi ❄`);
      state.reload();
      set(await api<SessionPayload>('GET', '/session'));
    } catch (e) { toast('error', errorText(e)); } finally { setBusy(false); }
  }
  return (
    <div className="page shell">
      <PageHead eyebrow="CÜZDAN / KAR TANELERİ" title={<>Kar taneleri <span className="text-gold display" style={{ fontStyle: 'italic' }}>biriktir</span></>} />
      {state.error && <ErrorState text={state.error.message} onRetry={state.reload} />}
      <div className="wallet">
        <section className="glass card wallet__balance">
          <span className="eyebrow">BAKİYE</span>
          <b className="wallet__amount mono">❄ {state.data?.balance ?? '…'}</b>
          <p className="muted" style={{ margin: 0 }}>Kar taneleri satın alınamaz; sezon boyunca etkileşimle kazanılır ve kar tanesi koleksiyonundaki özel süsleri açar.</p>
          <Button busy={busy} className="btn btn--gold btn--lg" disabled={!state.data || state.data.dailyClaimed || closed} onClick={daily}>{state.data?.dailyClaimed ? 'Bugünün hediyesi alındı ✓' : `Günlük hediyeni al · +${WALLET_RULES.daily}`}</Button>
        </section>
        <section className="glass card stack">
          <h2 className="h3">Nasıl kazanılır?</h2>
          <ul className="earn">
            <li><b>+{WALLET_RULES.daily}</b><span>Her gün uğra, günlük hediyeni al</span></li>
            <li><b>+{WALLET_RULES.firstTree}</b><span>Sezonun ilk ağacını kur</span></li>
            <li><b>+{WALLET_RULES.messageSent}</b><span>Bir ağaca mesaj bırak (günde {WALLET_RULES.messageSentDailyCap} kez)</span></li>
            <li><b>+{WALLET_RULES.messageReceived}</b><span>Ağacına mesaj gelsin (günde {WALLET_RULES.messageReceivedDailyCap} kez)</span></li>
            <li><b>+15…120</b><span>Pırıl büyüdükçe aşama ödülleri</span></li>
          </ul>
        </section>
      </div>
      <section className="section" style={{ paddingTop: 30 }}>
        <div className="section-head"><div><span className="eyebrow">KAR TANESİ KOLEKSİYONU</span><h2 className="h2" style={{ marginTop: 12 }}>Kazanılan süsler</h2></div><p>Bu öğeler hiçbir şekilde satılmaz. Bir kez açtığında hesabında kalır; Deluxe üyeler için zaten açıktır.</p></div>
        <div className="grid-auto">
          {earnable.map((i) => {
            const owned = usable(i);
            return (
              <article key={i.id} className="glass card stack earn-item">
                <span className="earn-item__art"><ItemThumb id={i.id} alt={i.name} /></span>
                <div className="row between"><b>{i.name}</b><span className={`badge ${owned ? 'badge--green' : 'badge--cyan'}`}>{owned ? 'Sende' : `❄ ${i.snowflakeCost}`}</span></div>
                <p className="muted" style={{ margin: 0, fontSize: 13 }}>{i.description}</p>
                <button className="btn btn--secondary btn--sm" disabled={owned || closed} onClick={() => setUnlock(i)}>{owned ? 'Koleksiyonunda' : 'Aç'}</button>
              </article>
            );
          })}
        </div>
      </section>
      <section className="glass card stack">
        <h2 className="h3">Son hareketler</h2>
        {state.data && !state.data.transactions.length && <p className="muted" style={{ margin: 0 }}>Henüz hareket yok.</p>}
        <div className="tx-list">
          {state.data?.transactions.map((t, i) => (
            <div key={i} className="tx"><span>{TX_LABEL[t.type] ?? t.type}</span><small className="muted">{formatShort(t.createdAt)}</small><b className={`mono ${t.amount < 0 ? 'tx--out' : 'tx--in'}`}>{t.amount > 0 ? '+' : ''}{t.amount}</b></div>
          ))}
        </div>
      </section>
      {unlock && <UnlockDialog item={unlock} onClose={() => setUnlock(null)} onUnlocked={() => state.reload()} />}
    </div>
  );
}

export function Piril() {
  useTitle('Pırıl');
  return <RequireUser><PirilInner /></RequireUser>;
}

function PirilInner() {
  const { set } = useSession();
  const toast = useToast();
  const state = useAsync(() => api<CharacterInfo>('GET', '/character'), []);
  const [preview, setPreview] = useState<number | null>(null);
  const [busy, setBusy] = useState(0);
  const info = state.data;
  const stage = preview ?? info?.stage ?? 0;
  const previewing = preview !== null && preview !== (info?.stage ?? 0);
  const view = useMemo<ViewerState>(() => ({ modelId: 'tree_snow_spruce', sceneId: 'aurora', topperId: 'topper_star_north', items: [{ uid: 'l', catalogId: 'lights_warm', kind: 'lights', transform: { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0 }, scale: 1 }, source: 'layout' }], characterStage: stage, focus: 'character' }), [stage]);
  async function claim(s: number) {
    setBusy(s);
    try {
      const r = await api<{ awarded: number }>('POST', '/character/claim', { stage: s });
      toast('success', `Pırıl’dan +${r.awarded} kar tanesi ❄`);
      state.reload();
      set(await api<SessionPayload>('GET', '/session'));
    } catch (e) { toast('error', errorText(e)); } finally { setBusy(0); }
  }
  return (
    <div className="page shell">
      <PageHead eyebrow={`SEZON KARAKTERİ · ${CHARACTER.species.toUpperCase()}`} title={<>Pırıl <span className="muted" style={{ fontSize: '0.5em' }}>aşama {info?.stage ?? 0}/4</span></>} />
      {state.error && <ErrorState text={state.error.message} onRetry={state.reload} />}
      <div className="piril">
        <div className="piril__stage glass"><TreeStage state={view} label={`Pırıl, aşama ${stage}`} intro={false} className="stage--piril" /></div>
        <div className="stack">
          <section className="glass card stack">
            <div className="row" style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <b>{CHARACTER.stages[stage]?.title}{previewing && <span className="badge" style={{ marginLeft: 8 }}>önizleme</span>}</b>
              {previewing && <button type="button" className="btn btn--ghost btn--sm" onClick={() => setPreview(null)}>Şu anki hali</button>}
            </div>
            <p className="muted" style={{ margin: 0 }}>{CHARACTER.stages[stage]?.perk} Ağaçlarına bu sezon <b>{info?.progress ?? 0}</b> mesaj geldi{info?.nextAt ? `; ${info.nextAt - info.progress} mesaj sonra bir sonraki aşama.` : '. Pırıl sezonun yıldızı!'}</p>
            <span className="meter meter--lg"><i style={{ width: `${info ? Math.min(100, (info.progress / (info.nextAt ?? Math.max(1, info.progress))) * 100) : 0}%` }} /></span>
          </section>
          <section className="glass card stack">
            <h2 className="h3">Aşamalar</h2>
            {CHARACTER.stages.map((s) => {
              const reward = info?.rewards.find((r) => r.stage === s.stage);
              return (
                <div key={s.stage} className="stage-row" data-reached={(info?.progress ?? 0) >= s.at}>
                  <button className="stage-row__dot" aria-label={`${s.title} önizle`} aria-pressed={stage === s.stage} onClick={() => setPreview(s.stage === preview ? null : s.stage)}>{s.stage}</button>
                  <span><b>{s.title}</b><small className="muted">{s.at === 0 ? 'Başlangıç' : `${s.at} mesajda açılır`} · {s.perk}</small></span>
                  {reward && (reward.claimed ? <span className="badge badge--green">+{reward.amount} alındı</span> : reward.reached ? <Button busy={busy === s.stage} className="btn btn--gold btn--sm" onClick={() => claim(s.stage)}>+{reward.amount} ❄ al</Button> : <span className="badge">+{reward.amount} ❄</span>)}
                </div>
              );
            })}
            <p className="field__hint" style={{ margin: 0 }}>Aşamaya dokunarak Pırıl’ın o halini önizleyebilirsin. Pırıl, ağaçlarının yanında ziyaretçilerine de görünür.</p>
          </section>
          <Link to="/dashboard" className="btn btn--secondary" style={{ justifySelf: 'start' }}>Ağacını paylaş, Pırıl büyüsün →</Link>
        </div>
      </div>
    </div>
  );
}
