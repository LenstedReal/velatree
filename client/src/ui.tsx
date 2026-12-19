import { useEffect, useMemo, useRef, useState, type ReactNode, type InputHTMLAttributes } from 'react';
import { catalogItem, sceneById, type SceneItem } from '../../shared/catalog.ts';
import type { TreeSummary } from '../../shared/types.ts';
import { ItemThumb } from './components/catalog.tsx';
import { Link, PUBLIC, navigate, readConsent, serverNow, useLocation, useOnline, useSession, writeConsent, type Consent } from './lib/core.tsx';

export const AVATAR_EMOJI: Record<string, string> = { av_snow: '❄️', av_star: '⭐', av_pine: '🌲', av_ember: '🔥', av_aurora: '🌌', av_frost: '🧊', av_candle: '🕯️', av_gift: '🎁' };

export function Logo() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <defs><linearGradient id="lg" x1="0" x2="1" y1="0" y2="1"><stop stopColor="#fff4d6" /><stop offset="1" stopColor="#f6c661" /></linearGradient></defs>
      <path d="M12 1.8l1.2 2.6 2.8.3-2.1 1.9.6 2.8L12 8l-2.5 1.4.6-2.8L8 4.7l2.8-.3z" fill="url(#lg)" />
      <path d="M12 9.5l3.6 4.6h-1.8l3.4 4.3h-2l2.6 3.4H6.2l2.6-3.4h-2l3.4-4.3H8.4z" fill="none" stroke="url(#lg)" strokeWidth="1.3" strokeLinejoin="round" />
    </svg>
  );
}

export function Brand() {
  return (
    <Link to="/" className="brand">
      <span className="brand__mark"><Logo /></span>
      <span className="brand__name"><b>VELA GLOW</b><small>TREE</small></span>
      <span className="sr-only">{PUBLIC.APP_NAME} ana sayfa</span>
    </Link>
  );
}

export function Header() {
  const { session } = useSession();
  const { path } = useLocation();
  const [open, setOpen] = useState(false);
  const user = session?.user;
  const closed = session?.season.phase === 'closed';
  const links: Array<[string, string]> = closed ? [['/', 'Ana sayfa'], ['/legal/retention', 'Veri ve arşiv']] : [['/discover', 'Keşfet'], ['/top', 'Top 100'], ['/premium', 'Premium']];
  const userLinks: Array<[string, string]> = user && !closed ? [['/dashboard', 'Ağaçlarım'], ['/friends', 'Arkadaşlar']] : [];
  useEffect(() => setOpen(false), [path]);
  return (
    <header className="site-header">
      <div className="shell site-header__bar glass">
        <Brand />
        <nav className={`nav ${open ? 'nav--open' : ''}`} aria-label="Ana menü">
          {[...links, ...userLinks].map(([to, label]) => <Link key={to} to={to} aria-current={path === to ? 'page' : undefined}>{label}</Link>)}
          {user && !closed && <Link to="/piril" aria-current={path === '/piril' ? 'page' : undefined}>Pırıl</Link>}
          {user?.role === 'admin' && <Link to="/admin" aria-current={path === '/admin' ? 'page' : undefined}>Yönetim</Link>}
        </nav>
        <div className="header-actions">
          {user ? (
            <>
              {session?.access.deluxe && <span className="badge badge--gold hide-sm">Deluxe</span>}
              {!closed && <Link to="/wallet" className="snow-chip" aria-label={`Kar tanesi bakiyesi: ${user.wallet.balance}`}><span aria-hidden="true">❄</span><b className="mono">{user.wallet.balance}</b></Link>}
              <Link to="/settings" className="avatar"><span aria-hidden="true">{AVATAR_EMOJI[user.avatar] ?? '❄️'}</span><span className="sr-only">Ayarlar</span></Link>
            </>
          ) : closed ? (
            <Link to="/login" className="btn btn--ghost btn--sm">Hesabım</Link>
          ) : session?.season.phase === 'reveal' ? (
            // Mühürler açıkken yeni ağaç kurulamaz; ziyaretçiyi mektuplarına yönlendir
            <Link to="/login" className="btn btn--primary btn--sm">Giriş yap</Link>
          ) : (
            <>
              <Link to="/login" className="btn btn--ghost btn--sm hide-sm">Giriş yap</Link>
              <Link to="/register" className="btn btn--primary btn--sm">Ağacını kur</Link>
            </>
          )}
          <button className="btn btn--ghost btn--sm menu-btn" aria-expanded={open} aria-label={open ? 'Menüyü kapat' : 'Menüyü aç'} onClick={() => setOpen((o) => !o)}>{open ? '✕' : '☰'}</button>
        </div>
      </div>
    </header>
  );
}

/** Sezon şeridi: Ocak'ta mühürler açıkken ve kapanışa yakın uyarılar. */
export function SeasonBanner() {
  const { session } = useSession();
  const season = session?.season;
  if (!season || season.phase !== 'reveal') return null;
  const daysLeft = Math.max(0, Math.ceil((Date.parse(season.closesAt) - serverNow()) / 86_400_000));
  return (
    <div className="season-banner" role="status">
      <span className="season-banner__glow" aria-hidden="true" />
      <b>Mühürler açıldı ✦</b>
      <span>Mektuplarını ve hediyelerini oku. Sezon {daysLeft} gün sonra kapanıyor; dilersen verilerini <Link to="/settings">indir</Link>.</span>
      {session?.user && <Link to="/dashboard" className="btn btn--gold btn--sm">Mektuplarıma git</Link>}
    </div>
  );
}

// Google AdSense: sitenin altında tek reklam alanı. Yayıncı kimliği tanımlıysa ve kullanıcı Deluxe değilse yüklenir.
// Rıza: AEA/BK/İsviçre'de Google'ın sertifikalı onay penceresi (CMP, reklam koduyla gelir) ister ve reklamı o yönetir;
// diğer ülkelerde sitenin kendi penceresinde "Kabul et" denmeden reklam kodu hiç yüklenmez.
declare global { interface Window { adsbygoogle?: unknown[]; googlefc?: { callbackQueue?: Array<() => void>; showRevocationMessage?: () => void } } }
// Yalnızca Google'ın onay mesajı AdSense'te yayındaysa (PUBLIC_ADSENSE_CMP=1) AEA rızası Google'a bırakılır.
const isEea = (session: { features: { consentRegion?: 'eea' | 'other' } } | null | undefined) => PUBLIC.ADSENSE_CMP && session?.features.consentRegion === 'eea';
/** Alt bilgideki "Çerez tercihleri": AEA'da reklam kodu yüklüyse Google'ın penceresini, değilse sitenin penceresini açar. */
export function openConsentSettings(eea: boolean) {
  if (eea && document.querySelector('script[data-adsense]')) {
    const fc = (window.googlefc = window.googlefc || {});
    (fc.callbackQueue = fc.callbackQueue || []).push(() => window.googlefc?.showRevocationMessage?.());
    return;
  }
  dispatchEvent(new Event('consent:open'));
}
export function AdSlot() {
  const { session } = useSession();
  const [consent, setConsent] = useState<Consent>(readConsent());
  const ref = useRef<HTMLModElement>(null);
  const enabled = Boolean(PUBLIC.ADSENSE_CLIENT && PUBLIC.ADSENSE_SLOT_FOOTER) && Boolean(session) && !session?.access.deluxe && (isEea(session) || consent?.ads === true);
  useEffect(() => {
    const onChange = () => setConsent(readConsent());
    addEventListener('consent:change', onChange);
    return () => removeEventListener('consent:change', onChange);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    if (!document.querySelector('script[data-adsense]')) {
      const s = document.createElement('script');
      s.async = true;
      s.dataset.adsense = '1';
      s.crossOrigin = 'anonymous';
      s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(PUBLIC.ADSENSE_CLIENT)}`;
      document.head.appendChild(s);
    }
    try { (window.adsbygoogle = window.adsbygoogle || []).push({}); } catch { /* reklam engelleyici */ }
  }, [enabled]);
  if (!enabled) return null;
  return (
    <aside className="ad-slot" aria-label="Reklam">
      <span className="ad-slot__label">REKLAM</span>
      <ins ref={ref} className="adsbygoogle" style={{ display: 'block' }} data-ad-client={PUBLIC.ADSENSE_CLIENT} data-ad-slot={PUBLIC.ADSENSE_SLOT_FOOTER} data-ad-format="auto" data-full-width-responsive="true" />
    </aside>
  );
}

export function ConsentBanner() {
  const { session } = useSession();
  const [consent, setConsent] = useState<Consent>(readConsent());
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const show = () => setOpen(true);
    addEventListener('consent:open', show);
    return () => removeEventListener('consent:open', show);
  }, []);
  // Oturum bilgisi gelmeden gösterilmez; AEA'da yalnızca elle açılırsa görünür (rızayı orada Google'ın penceresi alır).
  if (!open && (!session || consent || isEea(session))) return null;
  const choose = (ads: boolean) => { setConsent(writeConsent(ads)); setOpen(false); };
  return (
    <div className="consent glass" role="dialog" aria-label="Çerez tercihleri">
      <b>Çerez tercihlerin</b>
      <span className="muted">Giriş yapabilmen için gerekli çerezleri kullanırız. Sayfanın altındaki tek reklam alanı için Google çerezleri yalnızca izin verirsen yüklenir. <Link to="/legal/cookies">Çerez Politikası</Link></span>
      <div className="row">
        <button className="btn btn--primary btn--sm" onClick={() => choose(true)}>Kabul et</button>
        <button className="btn btn--secondary btn--sm" onClick={() => choose(false)}>Yalnızca zorunlu</button>
      </div>
    </div>
  );
}

export function Footer() {
  const { session } = useSession();
  const year = new Date(serverNow()).getFullYear();
  return (
    <footer className="site-footer">
      <div className="shell">
        <div className="footer-grid">
          <div className="stack">
            <Brand />
            <p className="muted" style={{ margin: 0, fontSize: 13.5, maxWidth: 320 }}>Işıklarını sen yak, dilekleri sevdiklerin assın. Mektuplar yılbaşı gecesi, aynı anda açılır.</p>
            <span className="row muted mono" style={{ fontSize: 10.5, letterSpacing: '.12em' }}><i className={`status-dot ${session?.season.phase === 'closed' ? 'status-dot--warn' : ''}`} /> {session?.season.phase === 'closed' ? 'SEZON KAPALI · 24 KASIM’DA AÇILIR' : session?.season.phase === 'reveal' ? 'MÜHÜRLER AÇIK · 31 OCAK’A KADAR' : 'SEZON AÇIK · 24 KASIM – 31 OCAK'}</span>
          </div>
          <div><h4>Ürün</h4><Link to="/discover">Keşfet</Link><Link to="/top">Top 100</Link><Link to="/premium">Premium</Link><Link to={session?.user ? '/dashboard' : '/register'}>Ağacını kur</Link><Link to="/wallet">Kar taneleri</Link><Link to="/#sss">Sık sorulanlar</Link></div>
          <div><h4>Yasal</h4><Link to="/legal/terms">Kullanım Koşulları</Link><Link to="/legal/privacy">Gizlilik Politikası</Link><Link to="/legal/kvkk">KVKK Aydınlatma</Link><Link to="/legal/cookies">Çerez Politikası</Link><Link to="/legal/refunds">İade ve İptal</Link><Link to="/legal/community">Topluluk Kuralları</Link></div>
          <div><h4>Destek</h4><a href={`mailto:${PUBLIC.SUPPORT_EMAIL}`}>{PUBLIC.SUPPORT_EMAIL}</a><Link to="/legal/retention">Veri saklama</Link><button className="btn btn--link" style={{ fontSize: 13.5, padding: '4px 0' }} onClick={() => openConsentSettings(isEea(session))}>Çerez tercihleri</button></div>
        </div>
        <AdSlot />
        <div className="footer-bottom"><span>© {year} {PUBLIC.APP_NAME.toUpperCase()} · LENSTEDREAL.XYZ</span>{session?.features.billing && <span>ÖDEMELER: DODO PAYMENTS (MERCHANT OF RECORD)</span>}</div>
      </div>
    </footer>
  );
}

export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return <div className="alert alert--warn" role="status" style={{ position: 'fixed', zIndex: 95, top: 90, left: '50%', transform: 'translateX(-50%)', width: 'min(520px, calc(100% - 28px))' }}>Bağlantın koptu. Değişikliklerin bağlantı gelince kaydedilecek.</div>;
}

export function Countdown({ target, label = 'Mektuplar açılıyor' }: { target: string; label?: string }) {
  const [now, setNow] = useState(serverNow());
  useEffect(() => { const t = setInterval(() => setNow(serverNow()), 1000); return () => clearInterval(t); }, []);
  const diff = Math.max(0, Date.parse(target) - now);
  const parts = [['GÜN', Math.floor(diff / 86_400_000)], ['SAAT', Math.floor(diff / 3_600_000) % 24], ['DK', Math.floor(diff / 60_000) % 60], ['SN', Math.floor(diff / 1000) % 60]] as const;
  if (!diff) return <div className="countdown glass"><span className="countdown__label"><b className="text-gold">Mühürler kırıldı ✦</b>Mektuplar açık</span></div>;
  return (
    <div className="countdown glass" role="timer" aria-label={`${label}: ${parts[0][1]} gün kaldı`}>
      <span className="countdown__label hide-sm">{label}<br /><span className="muted mono" style={{ fontSize: 10 }}>İSTANBUL SAATİYLE</span></span>
      {parts.map(([u, v]) => <span key={u} className="countdown__unit"><b>{String(v).padStart(2, '0')}</b><small>{u}</small></span>)}
    </div>
  );
}

export function sceneStyle(scene: SceneItem | undefined): Record<string, string> {
  const s = scene ?? sceneById('aurora');
  if (!s) return {};
  const [a, b, c] = s.theme.sky;
  const l = s.theme.lights;
  const fx: Record<string, string> = {
    aurora: `radial-gradient(60% 30% at 30% 22%, ${l[0]}55, transparent 70%), radial-gradient(50% 26% at 70% 16%, ${l[2]}44, transparent 70%)`,
    winter_village: `radial-gradient(30% 20% at 18% 70%, #ffb86b44, transparent 70%), radial-gradient(26% 18% at 84% 66%, #ff9b5440, transparent 70%)`,
    cozy_cabin: `radial-gradient(40% 30% at 82% 72%, #ff7a4555, transparent 70%), radial-gradient(30% 20% at 16% 30%, #ffd9a022, transparent 70%)`,
    frozen_lake: `radial-gradient(70% 18% at 50% 88%, #cfe9ff33, transparent 70%), radial-gradient(40% 26% at 22% 20%, #8fd3ff22, transparent 70%)`,
    candy_wonderland: `radial-gradient(40% 30% at 22% 30%, #ff8fd055, transparent 70%), radial-gradient(40% 30% at 78% 26%, #8ff0d444, transparent 70%)`,
    golden_sunset: `radial-gradient(70% 40% at 50% 92%, #ffc86166, transparent 70%), radial-gradient(40% 20% at 50% 30%, #ff8a5c33, transparent 70%)`,
  };
  return {
    '--scene-bg': `linear-gradient(180deg, ${a} 0%, ${b} 55%, ${c} 100%)`,
    '--scene-fx': fx[s.id] ?? 'none',
    '--scene-glow': s.theme.glow,
    '--l1': l[0] ?? '#fff', '--l2': l[1] ?? '#fff', '--l3': l[2] ?? '#fff',
  };
}

export function SceneArt({ sceneId, treeColor, children }: { sceneId: string; treeColor?: string; children?: ReactNode }) {
  const style = useMemo(() => ({ ...sceneStyle(sceneById(sceneId)), ...(treeColor ? { '--tree-color': treeColor } : {}) }), [sceneId, treeColor]);
  return (
    <div className="scene-art" style={style as React.CSSProperties} aria-hidden="true">
      <div className="scene-art__glow" />
      <div className="scene-art__tree" />
      <div className="scene-art__lights" />
      {children}
    </div>
  );
}

export function Field({ label, error, hint, children, aside }: { label: string; error?: string; hint?: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <label className={`field ${error ? 'field--error' : ''}`}>
      <span className="field__label"><span>{label}</span>{aside}</span>
      {children}
      {error ? <span className="field__error" role="alert">{error}</span> : hint ? <span className="field__hint">{hint}</span> : null}
    </label>
  );
}

export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [show, setShow] = useState(false);
  return (
    <span className="input-wrap">
      <input {...props} className="input" type={show ? 'text' : 'password'} />
      <button type="button" className="input-wrap__toggle" onClick={() => setShow((s) => !s)} aria-label={show ? 'Şifreyi gizle' : 'Şifreyi göster'}>{show ? 'GİZLE' : 'GÖSTER'}</button>
    </span>
  );
}

export function Button({ busy, children, className = 'btn btn--primary', ...rest }: { busy?: boolean; children: ReactNode; className?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...rest} className={className} disabled={busy || rest.disabled} aria-busy={busy ? 'true' : undefined}>{busy && <span className="spinner" aria-hidden="true" />}{children}</button>;
}

// Açık pencere sayısı: iç içe pencerede (ör. kilit penceresi) içteki kapanınca sayfa kaydırması açılmasın
let openModals = 0;

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  // Üst bileşen her çizimde yeni bir onClose verebilir; odak ve kaydırma yalnızca açılışta bir kez ayarlanır.
  // (Eskiden her yeniden çizimde odak en üste alınıyor, telefonda liste parmağın altında kayıyordu.)
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.querySelector<HTMLElement>('input, textarea, button:not(.modal__close)')?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    addEventListener('keydown', onKey);
    openModals += 1;
    document.body.style.overflow = 'hidden';
    return () => {
      removeEventListener('keydown', onKey);
      openModals = Math.max(0, openModals - 1);
      if (!openModals) document.body.style.overflow = '';
      prev?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && close.current()}>
      <div ref={ref} className="modal glass" role="dialog" aria-modal="true" aria-label={title}>
        <button className="modal__close" onClick={onClose} aria-label="Kapat">×</button>
        {children}
      </div>
    </div>
  );
}

export function Envelope({ open, seal = '✦', children }: { open: boolean; seal?: string; children: ReactNode }) {
  return (
    <div className="envelope" data-open={open ? 'true' : 'false'}>
      <div className="envelope__back" />
      <div className="envelope__letter">{children}</div>
      <div className="envelope__front" />
      <div className="envelope__flap" />
      <div className="envelope__seal" aria-hidden="true">{seal}</div>
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: string; title: string; text: string; action?: ReactNode }) {
  return (
    <div className="empty glass">
      <div className="empty__icon" aria-hidden="true">{icon}</div>
      <h3 className="h3">{title}</h3>
      <p className="muted" style={{ margin: 0, maxWidth: 420 }}>{text}</p>
      {action}
    </div>
  );
}

export function ErrorState({ text, onRetry }: { text: string; onRetry?: () => void }) {
  return (
    <div className="alert alert--error" role="alert">
      <span>{text}</span>
      {onRetry && <button className="btn btn--secondary btn--sm" onClick={onRetry} style={{ marginLeft: 'auto' }}>Tekrar dene</button>}
    </div>
  );
}

export function RequireUser({ children }: { children: ReactNode }) {
  const { session } = useSession();
  useEffect(() => { if (!session?.user) navigate(`/login?next=${encodeURIComponent(location.pathname + location.search)}`, true); }, [session?.user]);
  if (!session?.user) return null;
  return <>{children}</>;
}

export function TreeCard({ tree, rank, to, extra }: { tree: TreeSummary; rank?: number; to: string; extra?: ReactNode }) {
  const scene = sceneById(tree.sceneId);
  return (
    <a href={to} className="tree-card glass card--hover" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.button !== 0) return; e.preventDefault(); navigate(to); }}>
      <span className="tree-card__art">
        <ItemThumb id={tree.sceneId} alt="" scene />
        <span className="tree-card__tree"><ItemThumb id={tree.modelId} alt="" /></span>
        {rank !== undefined && <span className={`tree-card__rank ${rank <= 3 ? 'tree-card__rank--top' : ''}`}>#{rank}</span>}
      </span>
      <span className="tree-card__body">
        <span className="row between"><b>{tree.title}</b>{extra}</span>
        <span className="muted" style={{ fontSize: 13 }}>{tree.owner ? `${tree.owner.displayName} · ` : ''}{scene?.name} · {catalogItem(tree.modelId)?.name}</span>
        <span className="tree-card__stats"><span>✦ {tree.stats.ornaments} süs</span><span>🎁 {tree.stats.gifts ?? 0}</span><span>◉ {tree.stats.views}</span></span>
      </span>
    </a>
  );
}

/** Hediye kutusu açılış animasyonu (CSS 3B): kapak kalkar, kurdele çözülür, kart yükselir. */
export function GiftBox({ open, color = '#a3122b', ribbon = '#f6c661', children }: { open: boolean; color?: string; ribbon?: string; children: ReactNode }) {
  return (
    <div className="giftbox" data-open={open ? 'true' : 'false'} style={{ '--gift': color, '--ribbon': ribbon } as React.CSSProperties}>
      <div className="giftbox__card">{children}</div>
      <div className="giftbox__box"><i className="giftbox__band" /></div>
      <div className="giftbox__lid"><i className="giftbox__band" /><span className="giftbox__bow" /></div>
      <div className="giftbox__sparks" aria-hidden="true">{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ '--a': `${i * 30}deg` } as React.CSSProperties} />)}</div>
    </div>
  );
}

export function PageHead({ eyebrow, title, gold, children }: { eyebrow: string; title: ReactNode; gold?: boolean; children?: ReactNode }) {
  return (
    <div className="section-head">
      <div><span className={`eyebrow ${gold ? 'eyebrow--gold' : ''}`}>{eyebrow}</span><h1 className="h2" style={{ marginTop: 12 }}>{title}</h1></div>
      {children && <div className="row">{children}</div>}
    </div>
  );
}
