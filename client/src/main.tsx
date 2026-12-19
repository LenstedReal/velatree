import { StrictMode, Component, useEffect, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/app.css';
import './styles/features.css';
import type { SeasonInfo, SessionPayload } from '../../shared/types.ts';
import { SessionProvider, ToastProvider, api, matchRoute, navigate, setCsrf, syncServerTime, useLocation, useSession } from './lib/core.tsx';
import { ConsentBanner, Footer, Header, OfflineBanner, SeasonBanner } from './ui.tsx';
import { ClosedSeason, Discover, Landing, Legal, NotFound, Top100 } from './pages/public.tsx';
import { ForgotPassword, Login, Register, ResetPassword, Settings, VerifyEmail } from './pages/account.tsx';
import { CreateTree, Dashboard, Inbox, Sent } from './pages/trees.tsx';
import { TreePage } from './pages/tree.tsx';
import { TreeEditor } from './pages/editor.tsx';
import { Friends, ProfilePage } from './pages/social.tsx';
import { Piril, Wallet } from './pages/wallet.tsx';
import { Admin } from './pages/admin.tsx';
import { BillingReturn, Premium } from './pages/premium.tsx';

type Route = [string, (p: Record<string, string>) => ReactNode];

const ROUTES: Route[] = [
  ['/', () => <Landing />],
  ['/discover', () => <Discover />],
  ['/top', () => <Top100 />],
  ['/login', () => <Login />],
  ['/register', () => <Register />],
  ['/forgot-password', () => <ForgotPassword />],
  ['/reset-password', () => <ResetPassword />],
  ['/verify-email', () => <VerifyEmail />],
  ['/dashboard', () => <Dashboard />],
  ['/trees/new', () => <CreateTree />],
  ['/t/:slug/inbox', (p) => <Inbox slug={p.slug ?? ''} />],
  ['/t/:slug/edit', (p) => <TreeEditor slug={p.slug ?? ''} />],
  ['/t/:slug', (p) => <TreePage slug={p.slug ?? ''} />],
  ['/u/:handle', (p) => <ProfilePage handle={p.handle ?? ''} />],
  ['/friends', () => <Friends />],
  ['/sent', () => <Sent />],
  ['/wallet', () => <Wallet />],
  ['/piril', () => <Piril />],
  ['/premium', () => <Premium />],
  ['/billing/return', () => <BillingReturn />],
  ['/settings', () => <Settings />],
  ['/admin', () => <Admin />],
  ['/legal/:doc', (p) => <Legal doc={p.doc ?? ''} />],
];

// Sezon kapalıyken yalnızca bunlar çalışır (hesap yönetimi, veri indirme/silme, yasal metinler).
const CLOSED_ROUTES = new Set(['/login', '/forgot-password', '/reset-password', '/settings', '/legal/:doc']);

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: unknown) { console.error(error); }
  render() {
    if (this.state.failed) return <div className="page shell shell--narrow"><div className="alert alert--error">Bu sayfa yüklenirken bir sorun oluştu. <button className="btn btn--secondary btn--sm" onClick={() => location.reload()}>Yenile</button></div></div>;
    return this.props.children;
  }
}

let shellOnly = false;

function App() {
  const { path } = useLocation();
  const { session, refresh } = useSession();
  const closed = session?.season.phase === 'closed';
  useEffect(() => {
    // Kapalı sezonda hesap sayfalarına geçilince gerçek oturum alınır (sunucu yalnızca o an uyanır).
    if (shellOnly && ['/login', '/forgot-password', '/reset-password', '/settings'].includes(path)) {
      shellOnly = false;
      refresh().catch(() => {});
    }
  }, [path, refresh]);
  useEffect(() => {
    const hash = location.hash.slice(1);
    if (hash) setTimeout(() => document.getElementById(hash)?.scrollIntoView({ behavior: 'smooth' }), 50);
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [path]);
  let view: ReactNode = <NotFound />;
  for (const [pattern, render] of ROUTES) {
    const params = matchRoute(pattern, path);
    if (!params) continue;
    view = closed && !CLOSED_ROUTES.has(pattern) ? <ClosedSeason /> : render(params);
    break;
  }
  const immersive = /^\/t\/[^/]+\/edit$/.test(path);
  return (
    <>
      <a href="#main" className="skip-link">İçeriğe geç</a>
      {!immersive && <Header />}
      <SeasonBanner />
      <OfflineBanner />
      <main id="main" tabIndex={-1} style={{ outline: 'none' }}><Boundary key={path}>{view}</Boundary></main>
      {!immersive && <Footer />}
      <ConsentBanner />
    </>
  );
}

/** Kapalı sezonda Render'ı uyandırmadan gösterilen oturumsuz kabuk. */
function closedSession(season: SeasonInfo & { serverTime?: number }): SessionPayload {
  return { user: null, csrfToken: null, access: { deluxe: false, deluxeUntil: null, items: [] }, season, serverTime: season.serverTime ?? Date.now(), limits: { trees: 0 }, features: { billing: false, google: false, push: false, consentRegion: 'other' } };
}

async function start() {
  const boot = window.__BOOT__;
  const status = boot ? await boot.server : null;
  let session: SessionPayload | null = null;
  const closedAllowed = ['/login', '/forgot-password', '/reset-password', '/settings'].includes(location.pathname);
  if (status?.status === 'closed' && status.season && !closedAllowed) {
    session = closedSession(status.season);
    shellOnly = true;
    syncServerTime(session.serverTime);
  } else {
    try {
      session = await api<SessionPayload>('GET', '/session', undefined, { timeoutMs: 30_000 });
      setCsrf(session.csrfToken);
      syncServerTime(session.serverTime);
    } catch {
      boot?.fail('Sayfa yüklenemedi. İnternetini kontrol edip yeniden dener misin?');
      return;
    }
  }
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <SessionProvider initial={session}>
        <ToastProvider><App /></ToastProvider>
      </SessionProvider>
    </StrictMode>,
  );
  requestAnimationFrame(() => boot?.appReady());
}

void start();
export { navigate };
