import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AVATARS, catalogBySku, planById } from '../../../shared/catalog.ts';
import type { SessionPayload } from '../../../shared/types.ts';
import { ApiError, Link, PUBLIC, api, errorText, formatDate, navigate, useAsync, useLocation, useSession, useTitle, useToast } from '../lib/core.tsx';
import { AVATAR_EMOJI, Button, ErrorState, Field, Modal, PasswordInput, RequireUser } from '../ui.tsx';
import { useHumanCheck } from '../components/turnstile.tsx';
import { PushSettings } from '../components/notifications.tsx';

function AuthCard({ eyebrow, title, intro, children, foot }: { eyebrow: string; title: string; intro: string; children: ReactNode; foot?: ReactNode }) {
  return (
    <div className="page shell" style={{ display: 'grid', placeItems: 'center' }}>
      <section className="glass" style={{ width: 'min(100%, 460px)', padding: 'clamp(22px, 5vw, 36px)' }}>
        <span className="eyebrow">{eyebrow}</span>
        <h1 className="h2" style={{ margin: '12px 0 8px' }}>{title}</h1>
        <p className="muted" style={{ margin: '0 0 22px', fontSize: 14 }}>{intro}</p>
        {children}
        {foot && <div style={{ marginTop: 22, textAlign: 'center', fontSize: 13.5 }} className="muted">{foot}</div>}
      </section>
    </div>
  );
}

// Google ile giriş: tam sayfa geçişi (/api/v1/auth/google/start → Google → geri dönüş). Hata olursa /login?google=<kod>.
const GOOGLE_PROBLEMS: Record<string, string> = {
  iptal: 'Google ile giriş iptal edildi. İstersen tekrar deneyebilir ya da e-postanla devam edebilirsin.',
  sure: 'Giriş isteğinin süresi doldu. Bir kez daha dener misin?',
  hata: 'Google ile giriş şu an tamamlanamadı. Biraz sonra tekrar dener misin?',
  gecici: 'Ağaçlar uyanıyor. Birkaç saniye sonra tekrar dener misin?',
  eposta: 'Google hesabının e-posta adresi doğrulanmamış görünüyor. E-postanla kayıt olabilirsin.',
  kapali: 'Yeni hesaplar her yıl 24 Kasım’da açılıyor. Hesabın varsa giriş yapabilirsin.',
  askida: 'Hesabın askıya alınmış. Destek ekibine yazabilirsin.',
  baska: 'Bu e-posta adresi başka bir Google hesabına bağlı. E-posta ve şifrenle giriş yapabilirsin.',
  yok: 'Google ile giriş şu an kullanılamıyor. E-postanla devam edebilirsin.',
};

function GoogleOption({ next, verb }: { next: string; verb: 'giriş' | 'kayıt' }) {
  const { session } = useSession();
  if (!session?.features.google) return null;
  const href = `/api/v1/auth/google/start${next && next !== '/dashboard' ? `?next=${encodeURIComponent(next)}` : ''}`;
  return (
    <div className="stack" style={{ gap: 14, marginBottom: 18 }}>
      <a className="btn btn--google btn--block btn--lg" href={href} rel="nofollow">
        {/* Google'ın standart çok renkli "G" logosu (marka kurallarına göre renkleri değiştirilmez) */}
        <svg className="btn--google__g" viewBox="0 0 48 48" width="20" height="20" aria-hidden="true" focusable="false">
          <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
          <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
          <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
          <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
        </svg>
        <span>Google ile devam et</span>
      </a>
      <p className="muted" style={{ margin: 0, fontSize: 12, lineHeight: 1.5, textAlign: 'center' }}>
        Google ile {verb === 'kayıt' ? 'kayıt olarak' : 'devam ederek'} <Link to="/legal/terms">Kullanım Koşulları</Link>’nı ve <Link to="/legal/privacy">Gizlilik Politikası</Link>’nı kabul etmiş, 13 yaşından büyük olduğunu onaylamış olursun. Yalnızca adın ve e-posta adresin alınır.
      </p>
      <div className="auth-or" role="separator"><span>ya da e-postayla</span></div>
    </div>
  );
}

const fieldErrors = (e: unknown) => Object.fromEntries((e instanceof ApiError ? e.fields : []).map((f) => [f.path, f.message]));
// Kapalı sezonda panel yerine Ayarlar açılır (orada veri indirme ve hesap silme var)
const homeFor = (session: SessionPayload | null) => (session?.season.phase === 'closed' ? '/settings' : '/dashboard');
const nextPath = (search: string, fallback = '/dashboard') => { const n = new URLSearchParams(search).get('next'); return n && n.startsWith('/') && !n.startsWith('//') ? n : fallback; };
// E-posta doğrulama bağlantısı açılınca ziyaretçiyi geldiği ağaca geri götürmek için (aynı tarayıcıda)
const AFTER_VERIFY = 'vgt.after-verify';

/** Zaten giriş yapmış biri giriş/kayıt sayfasına gelirse formu göstermek yerine yoluna devam ettir.
 *  Form gönderilince dönen işaret true yapılır; yönlendirmeyi o an form kendisi yapar. */
function useLeaveIfSignedIn(target: string) {
  const { session } = useSession();
  const signedIn = Boolean(session?.user);
  const handled = useRef(false);
  useEffect(() => { if (signedIn && !handled.current) { handled.current = true; navigate(target, true); } }, [signedIn, target]);
  return handled;
}

export function Login() {
  useTitle('Giriş yap');
  const { session, set } = useSession();
  const { search } = useLocation();
  const target = nextPath(search, homeFor(session));
  const handled = useLeaveIfSignedIn(target);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(() => GOOGLE_PROBLEMS[new URLSearchParams(search).get('google') ?? ''] ?? '');
  const human = useHumanCheck('login');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try {
      const s = await api<SessionPayload>('POST', '/auth/login', await human.withToken({ email: f.get('email'), password: f.get('password') }));
      handled.current = true;
      set(s);
      navigate(nextPath(search, homeFor(s)), true);
    } catch (err) { setError(errorText(err)); human.reset(); } finally { setBusy(false); }
  }
  return (
    <AuthCard eyebrow="HESAP / GİRİŞ" title="Tekrar hoş geldin." intro="Ağacın seni bekliyor." foot={<>Hesabın yok mu? <Link to={target === '/dashboard' || target === '/settings' ? '/register' : `/register?next=${encodeURIComponent(target)}`} className="btn btn--link">Kayıt ol</Link></>}>
      <GoogleOption next={target} verb="giriş" />
      <form className="stack" onSubmit={submit} noValidate>
        {error && <div className="alert alert--error" role="alert">{error}</div>}
        <Field label="E-posta"><input className="input" name="email" type="email" autoComplete="email" required placeholder="sen@ornek.com" /></Field>
        <Field label="Şifre" aside={<Link to="/forgot-password" className="btn btn--link" >Şifremi unuttum</Link>}><PasswordInput name="password" autoComplete="current-password" required /></Field>
        {human.widget}
        <Button busy={busy} className="btn btn--primary btn--block btn--lg" type="submit">Giriş yap</Button>
      </form>
    </AuthCard>
  );
}

export function Register() {
  useTitle('Kayıt ol');
  const { session, set } = useSession();
  const { search } = useLocation();
  const hasNext = new URLSearchParams(search).has('next');
  const next = hasNext ? nextPath(search) : '/trees/new?welcome=1';
  const handled = useLeaveIfSignedIn(hasNext ? next : homeFor(session));
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const human = useHumanCheck('register');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setErrors({}); setError('');
    try {
      const s = await api<SessionPayload>('POST', '/auth/register', await human.withToken({ displayName: f.get('displayName'), email: f.get('email'), password: f.get('password'), acceptTerms: f.get('terms') === 'on', ageConfirmed: f.get('age') === 'on' }));
      handled.current = true;
      // Bir ağaçtan gelindiyse doğrulama bağlantısı açılınca oraya geri dönülsün
      if (hasNext) { try { localStorage.setItem(AFTER_VERIFY, next); } catch { /* gizli mod */ } }
      set(s);
      navigate(next, true);
    } catch (err) { setErrors(fieldErrors(err)); setError(errorText(err)); human.reset(); } finally { setBusy(false); }
  }
  return (
    <AuthCard eyebrow="HESAP / KAYIT" title="Ağacını kur." intro="Bir dakikadan kısa sürer." foot={<>Zaten hesabın var mı? <Link to={next === '/trees/new?welcome=1' ? '/login' : `/login?next=${encodeURIComponent(next)}`} className="btn btn--link">Giriş yap</Link></>}>
      <GoogleOption next={next} verb="kayıt" />
      <form className="stack" onSubmit={submit} noValidate>
        {error && !Object.keys(errors).length && <div className="alert alert--error" role="alert">{error}</div>}
        <Field label="Görünen ad" error={errors.displayName} hint="Mesajlarında bu ad görünür."><input className="input" name="displayName" autoComplete="nickname" required maxLength={32} placeholder="Adın ya da takma adın" /></Field>
        <Field label="E-posta" error={errors.email}><input className="input" name="email" type="email" autoComplete="email" required placeholder="sen@ornek.com" /></Field>
        <Field label="Şifre" error={errors.password} hint="En az 8 karakter; yaygın şifreleri kabul etmiyoruz."><PasswordInput name="password" autoComplete="new-password" required minLength={8} /></Field>
        <label className="check"><input type="checkbox" name="terms" required /><span><Link to="/legal/terms">Kullanım Koşulları</Link>’nı ve <Link to="/legal/privacy">Gizlilik Politikası</Link>’nı okudum, kabul ediyorum.</span></label>
        {errors.acceptTerms && <span className="field__error">{errors.acceptTerms}</span>}
        <label className="check"><input type="checkbox" name="age" required /><span>13 yaşından büyüğüm. (18 yaş altıysan satın alımlar için veli onayı gerekir.)</span></label>
        {errors.ageConfirmed && <span className="field__error">{errors.ageConfirmed}</span>}
        {human.widget}
        <Button busy={busy} className="btn btn--gold btn--block btn--lg" type="submit">Hesabımı oluştur</Button>
      </form>
    </AuthCard>
  );
}

export function ForgotPassword() {
  useTitle('Şifremi unuttum');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const human = useHumanCheck('forgot');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = new FormData(e.currentTarget).get('email');
    setBusy(true); setError('');
    try { await api('POST', '/auth/forgot-password', await human.withToken({ email })); setDone(true); } catch (err) { setError(errorText(err)); human.reset(); } finally { setBusy(false); }
  }
  return (
    <AuthCard eyebrow="HESAP / KURTARMA" title="Şifreni sıfırla." intro="E-posta adresini yaz; hesabın varsa 30 dakika geçerli bir bağlantı göndereceğiz." foot={<Link to="/login" className="btn btn--link">Girişe dön</Link>}>
      {done ? <div className="alert alert--success" role="status">Bu adrese kayıtlı bir hesap varsa sıfırlama bağlantısı yolda. Gelen kutunu ve gereksiz klasörünü kontrol et.</div> : (
        <form className="stack" onSubmit={submit} noValidate>
          {error && <div className="alert alert--error" role="alert">{error}</div>}
          <Field label="E-posta"><input className="input" name="email" type="email" autoComplete="email" required /></Field>
          {human.widget}
          <Button busy={busy} className="btn btn--primary btn--block btn--lg" type="submit">Bağlantı gönder</Button>
        </form>
      )}
    </AuthCard>
  );
}

function useToken() {
  const [token] = useState(() => new URLSearchParams(location.search).get('token') ?? '');
  useEffect(() => { if (token) history.replaceState(null, '', location.pathname); }, [token]); // belirteç adres çubuğunda kalmasın
  return token;
}

export function ResetPassword() {
  useTitle('Yeni şifre');
  const token = useToken();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    if (f.get('password') !== f.get('confirm')) { setError('Şifreler eşleşmiyor.'); return; }
    setBusy(true); setError('');
    try { await api('POST', '/auth/reset-password', { token, password: f.get('password') }); setDone(true); } catch (err) { setError(errorText(err)); } finally { setBusy(false); }
  }
  return (
    <AuthCard eyebrow="HESAP / YENİ ŞİFRE" title="Yeni şifreni belirle." intro="Şifren değişince diğer tüm cihazlarda çıkış yapılır.">
      {!token ? <div className="alert alert--error"><span>Bağlantı eksik ya da bozuk. <Link to="/forgot-password">Yeni bağlantı iste</Link>.</span></div> : done ? (
        <div className="stack"><div className="alert alert--success">Şifren güncellendi.</div><Link to="/login" className="btn btn--primary">Giriş yap</Link></div>
      ) : (
        <form className="stack" onSubmit={submit} noValidate>
          {error && <div className="alert alert--error" role="alert">{error}</div>}
          <Field label="Yeni şifre"><PasswordInput name="password" autoComplete="new-password" required minLength={8} /></Field>
          <Field label="Yeni şifre (tekrar)"><PasswordInput name="confirm" autoComplete="new-password" required minLength={8} /></Field>
          <Button busy={busy} className="btn btn--primary btn--block btn--lg" type="submit">Şifremi güncelle</Button>
        </form>
      )}
    </AuthCard>
  );
}

export function VerifyEmail() {
  useTitle('E-posta doğrulama');
  const token = useToken();
  const { set } = useSession();
  const [state, setState] = useState<'run' | 'ok' | 'err'>(token ? 'run' : 'err');
  const [error, setError] = useState('Bağlantı eksik ya da bozuk.');
  const [returnPath] = useState(() => { try { const p = localStorage.getItem(AFTER_VERIFY); return p && p.startsWith('/') && !p.startsWith('//') ? p : null; } catch { return null; } });
  useEffect(() => {
    if (!token) return;
    api<{ verified: boolean; session: SessionPayload }>('POST', '/auth/verify-email', { token })
      .then((r) => { set(r.session); setState('ok'); try { localStorage.removeItem(AFTER_VERIFY); } catch { /* gizli mod */ } })
      .catch((err) => { setError(errorText(err)); setState('err'); });
  }, [token, set]);
  const back = state === 'ok' ? returnPath : null;
  return (
    <AuthCard eyebrow="HESAP / DOĞRULAMA" title={state === 'ok' ? 'E-postan doğrulandı ✦' : state === 'run' ? 'Doğrulanıyor…' : 'Doğrulanamadı'} intro={state === 'ok' ? (back ? 'Artık mesaj bırakabilirsin. Kaldığın ağaca dönüp süsünü as.' : 'Artık ağacını herkese açabilir, mesaj bırakabilir ve Premium alabilirsin.') : state === 'run' ? 'Bir saniye.' : error}>
      <div className="stack" style={{ gap: 10 }}>
        {back && <Link to={back} className="btn btn--gold btn--block">Kaldığın ağaca dön ✦</Link>}
        <Link to="/dashboard" className={`btn ${back ? 'btn--secondary' : 'btn--primary'} btn--block`}>Ağaçlarıma git</Link>
      </div>
    </AuthCard>
  );
}

export function VerifyBanner() {
  const { session } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!session?.user || session.user.emailVerified) return null;
  return (
    <div className="alert alert--warn" style={{ marginBottom: 20 }}>
      <span><b>E-postanı doğrula.</b> {session.user.email} adresine gönderdiğimiz bağlantıya tıkla; ağacını herkese açmak ve mesaj bırakmak için gerekli.</span>
      <Button busy={busy} className="btn btn--secondary btn--sm" style={{ marginLeft: 'auto' }} onClick={async () => { setBusy(true); try { await api('POST', '/auth/resend-verification', {}); toast('success', 'Doğrulama e-postası yeniden gönderildi.'); } catch (e) { toast('error', errorText(e)); } finally { setBusy(false); } }}>Tekrar gönder</Button>
    </div>
  );
}

interface SessionRow { id: string; current: boolean; userAgent: string; ipPrefix: string; createdAt: string; lastSeenAt: string }

/** Tarayıcı kimliğinden okunur cihaz adı: "Chrome · Android" gibi (her tarayıcı "Mozilla/5.0" ile başlar). */
export function deviceLabel(ua: string): string {
  const browser = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /EdgA?\/|Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : '';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad|iPod/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'ChromeOS' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return [browser, os].filter(Boolean).join(' · ') || 'Bilinmeyen cihaz';
}
interface EntRow { sku: string; kind: string; source: string; status: string; renewing: boolean; accessUntil: string | null }

/** İptal edilen abonelik dönem sonuna kadar açık kalır; kullanıcı yenilenip yenilenmeyeceğini görmeli. */
export function deluxeStatus(until: string | null, items?: EntRow[]): string {
  if (!until) return 'Premium Deluxe aktif.';
  const date = formatDate(until);
  const rows = items?.filter((i) => i.kind === 'deluxe' && i.status === 'active' && i.source === 'dodo') ?? [];
  if (!rows.length) return `Premium Deluxe aktif · ${date} tarihine kadar.`; // liste yüklenirken ya da hediye erişim
  return rows.some((i) => i.renewing)
    ? `Premium Deluxe aktif · ${date} tarihinde yenilenir.`
    : `Premium Deluxe aktif · Aboneliğin iptal edildi; ${date} tarihine kadar açık kalır, yenilenmez.`;
}

export function Settings() {
  useTitle('Ayarlar');
  return <RequireUser><SettingsInner /></RequireUser>;
}

function SettingsInner() {
  const { session, set, refresh, logout } = useSession();
  const toast = useToast();
  const user = session!.user!;
  const [name, setName] = useState(user.displayName);
  const [handle, setHandle] = useState(user.handle);
  const [avatar, setAvatar] = useState(user.avatar);
  const [busy, setBusy] = useState('');
  const [deleting, setDeleting] = useState(false);
  const sessions = useAsync(() => api<{ items: SessionRow[] }>('GET', '/auth/sessions'), []);
  const billing = useAsync(() => api<{ items: EntRow[]; portalAvailable: boolean }>('GET', '/billing/entitlements'), []);

  const run = async (key: string, fn: () => Promise<void>) => { setBusy(key); try { await fn(); } catch (e) { toast('error', errorText(e)); } finally { setBusy(''); } };

  return (
    <div className="page shell shell--narrow stack" style={{ gap: 22 }}>
      <div><span className="eyebrow">HESAP / AYARLAR</span><h1 className="h2" style={{ marginTop: 12 }}>Ayarlar</h1></div>
      <VerifyBanner />
      <section className="glass card stack">
        <h2 className="h3">Profil</h2>
        <div className="grid-2">
          <Field label="Görünen ad"><input className="input" value={name} maxLength={32} onChange={(e) => setName(e.target.value)} /></Field>
          <Field label="Kullanıcı adı" hint="3–20 karakter: küçük harf, rakam, nokta, alt çizgi. Profil bağlantın: /u/kullaniciadi"><span className="input-prefix"><span aria-hidden="true">@</span><input className="input" value={handle} maxLength={20} autoCapitalize="none" spellCheck={false} onChange={(e) => setHandle(e.target.value.toLowerCase().replace(/[^a-z0-9_.]/g, ''))} /></span></Field>
        </div>
        <div className="field"><span className="field__label">Avatar</span><div className="row">{AVATARS.map((a) => <button key={a} type="button" className="avatar" aria-pressed={avatar === a} style={avatar === a ? { borderColor: 'var(--border-glow)', boxShadow: 'var(--glow-cyan-sm)' } : undefined} onClick={() => setAvatar(a)} aria-label={a}>{AVATAR_EMOJI[a]}</button>)}</div></div>
        <Button busy={busy === 'profile'} style={{ justifySelf: 'start' }} onClick={() => run('profile', async () => { set(await api<SessionPayload>('PATCH', '/users/me', { displayName: name, avatar, ...(handle !== user.handle ? { handle } : {}) })); toast('success', 'Profil güncellendi.'); })}>Kaydet</Button>
      </section>

      <section className="glass card stack">
        <div className="row between"><h2 className="h3">Şifre ve güvenlik</h2>{user.google && <span className="badge badge--green">Google hesabın bağlı</span>}</div>
        {!user.hasPassword && <p className="muted" style={{ margin: 0 }}>Google ile giriş yapıyorsun; şifreye ihtiyacın yok. İstersen giriş sayfasındaki “Şifremi unuttum” ile e-postana gelen bağlantıdan bir şifre de belirleyebilirsin.</p>}
        {user.hasPassword && <form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const form = e.currentTarget; void run('pw', async () => { set(await api<SessionPayload>('POST', '/auth/change-password', { currentPassword: f.get('current'), newPassword: f.get('next') })); form.reset(); toast('success', 'Şifren değişti; diğer cihazlarda çıkış yapıldı.'); sessions.reload(); }); }}>
          <div className="grid-2"><Field label="Mevcut şifre"><PasswordInput name="current" autoComplete="current-password" required /></Field><Field label="Yeni şifre"><PasswordInput name="next" autoComplete="new-password" required minLength={8} /></Field></div>
          <Button busy={busy === 'pw'} className="btn btn--secondary" style={{ justifySelf: 'start' }} type="submit">Şifremi değiştir</Button>
        </form>}
        <hr className="divider" />
        <div className="row between"><b>Giriş yapılan cihazlar</b><Button busy={busy === 'all'} className="btn btn--ghost btn--sm" onClick={() => run('all', async () => { await api('POST', '/auth/logout-all', {}); await refresh(); navigate('/login'); })}>Tüm cihazlardan çık</Button></div>
        {sessions.error && <ErrorState text={sessions.error.message} onRetry={sessions.reload} />}
        {sessions.data?.items.map((s) => (
          <div key={s.id} className="row between" style={{ fontSize: 13 }}>
            <span><b>{/Mobile|Android|iPhone|iPad/.test(s.userAgent) ? '📱' : '💻'} {deviceLabel(s.userAgent)}</b> {s.current && <span className="badge badge--green">Bu cihaz</span>}<br /><span className="muted">Son görülme {formatDate(s.lastSeenAt)} · {s.ipPrefix}</span></span>
            {!s.current && <button className="btn btn--ghost btn--sm" onClick={() => run('s' + s.id, async () => { await api('DELETE', `/auth/sessions/${s.id}`); sessions.reload(); })}>Çıkış yap</button>}
          </div>
        ))}
      </section>

      <section className="glass card stack">
        <h2 className="h3">Bildirimler</h2>
        <PushSettings />
        <hr className="divider" />
        <label className="row between" style={{ gap: 16 }}>
          <span><b>E-posta bildirimleri</b><br /><span className="muted" style={{ fontSize: 13 }}>1 Ocak 00:00’da “Mektupların açıldı” e-postası</span></span>
          <span className="switch"><input type="checkbox" checked={user.settings.emailNotifications} disabled={busy === 'mail'} onChange={(e) => { const on = e.target.checked; void run('mail', async () => { set(await api<SessionPayload>('PATCH', '/users/me', { settings: { emailNotifications: on } })); }); }} /><span /></span>
        </label>
      </section>

      <section className="glass card stack">
        <h2 className="h3">Ödeme ve Premium</h2>
        {session!.access.deluxe ? <div className="alert alert--success">{deluxeStatus(session!.access.deluxeUntil, billing.data?.items)}</div> : <p className="muted" style={{ margin: 0 }}>Aktif bir aboneliğin yok. <Link to="/premium">Premium’u incele</Link>.</p>}
        {billing.data?.items.filter((i) => i.status === 'active').map((i) => <span key={i.sku} className="badge badge--gold" style={{ justifySelf: 'start' }}>{planById(i.sku)?.name ?? catalogBySku(i.sku)?.name ?? i.sku}</span>)}
        {billing.data?.portalAvailable && <Button busy={busy === 'portal'} className="btn btn--secondary" style={{ justifySelf: 'start' }} onClick={() => run('portal', async () => { const r = await api<{ url: string }>('POST', '/billing/portal', {}); location.href = r.url; })}>Aboneliği ve faturaları yönet</Button>}
      </section>

      <section className="glass card stack">
        <h2 className="h3">Gizlilik ve veri</h2>
        <p className="muted" style={{ margin: 0 }}>KVKK ve GDPR kapsamındaki haklarını buradan kullanabilirsin. Ayrıntılar: <Link to="/legal/retention">Veri saklama</Link>.</p>
        <div className="row">
          <a className="btn btn--secondary" href="/api/v1/users/me/export" download>Verilerimi indir (JSON)</a>
          <button className="btn btn--ghost" onClick={() => dispatchEvent(new Event('consent:open'))}>Çerez tercihleri</button>
          <button className="btn btn--danger" onClick={() => setDeleting(true)}>Hesabımı sil</button>
        </div>
      </section>
      <button className="btn btn--ghost" style={{ justifySelf: 'start' }} onClick={() => run('logout', async () => { await logout(); navigate('/'); })}>Çıkış yap</button>
      {deleting && <DeleteAccount onClose={() => setDeleting(false)} />}
      <p className="muted mono" style={{ fontSize: 10.5 }}>{PUBLIC.APP_NAME} · {user.email} · üyelik {formatDate(user.createdAt)}</p>
    </div>
  );
}

function DeleteAccount({ onClose }: { onClose: () => void }) {
  const { session, refresh } = useSession();
  const hasPassword = session?.user?.hasPassword !== false;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <Modal title="Hesabı sil" onClose={onClose}>
      <h2 className="h3" style={{ marginBottom: 10 }}>Hesabını kalıcı olarak sil</h2>
      <p className="muted" style={{ fontSize: 14 }}>Ağaçların ve ağaçlarına bırakılan tüm mektuplar silinir, tüm cihazlarda çıkış yapılır. Başkalarına bıraktığın mesajlar “Anonim” olarak kalır. Bu işlem geri alınamaz.</p>
      <form className="stack" onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); setBusy(true); setError(''); try { await api('DELETE', '/users/me', { ...(hasPassword ? { password: f.get('password') } : {}), confirm: f.get('confirm') }); await refresh(); navigate('/'); } catch (err) { setError(errorText(err)); } finally { setBusy(false); } }}>
        {error && <div className="alert alert--error">{error}</div>}
        {hasPassword && <Field label="Şifren"><PasswordInput name="password" autoComplete="current-password" required /></Field>}
        <Field label="Onaylamak için SİL yaz"><input className="input" name="confirm" required autoComplete="off" /></Field>
        <Button busy={busy} className="btn btn--danger btn--block" type="submit">Hesabımı kalıcı olarak sil</Button>
      </form>
    </Modal>
  );
}
