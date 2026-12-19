import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { SCENES } from '../../../shared/catalog.ts';
import { SHOWCASE, showcaseItems } from '../../../shared/showcase.ts';
import type { TreeSummary } from '../../../shared/types.ts';
import { Link, PUBLIC, api, formatDate, useAsync, useMedia, useSeason, useSession, useTitle } from '../lib/core.tsx';
import { Countdown, EmptyState, Envelope, ErrorState, PageHead, TreeCard } from '../ui.tsx';
import { ItemThumb, heroUrl } from '../components/catalog.tsx';
import { TreeStage } from '../components/stage.tsx';
import type { ViewerState } from '../engine/viewer.ts';
import { detectQuality, preloadEngine, webgl2Supported } from '../engine/caps.ts';
import privacy from '../legal/privacy.md';
import kvkk from '../legal/kvkk.md';
import terms from '../legal/terms.md';
import cookies from '../legal/cookies.md';
import refunds from '../legal/refunds.md';
import community from '../legal/community.md';
import retention from '../legal/retention.md';

export function Landing() {
  useTitle('Ağacını kur, mektuplar yılbaşında açılsın');
  const { session } = useSession();
  const { season, reveal } = useSeason();
  const [opened, setOpened] = useState(false);
  const [live, setLive] = useState(false);
  const [liveReady, setLiveReady] = useState(false);
  const wide = useMedia('(min-width: 1001px)');
  useEffect(() => {
    if (!webgl2Supported() || detectQuality() === 'low' || !wide) return;
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    const t = idle ? idle(() => setLive(true), { timeout: 2500 }) : window.setTimeout(() => setLive(true), 1500);
    return () => { if (!idle) clearTimeout(t); };
  }, [wide]);
  const showcase = useMemo<ViewerState>(() => ({ ...SHOWCASE, items: showcaseItems() }), []);
  // 1 Ocak'tan sonra yeni ağaç kurulamaz: davet "mektuplarını aç"a döner
  const cta = session?.user ? '/dashboard' : reveal ? '/login' : '/register';
  const ctaText = reveal ? 'Mektuplarını aç' : 'Ağacını ücretsiz kur';
  return (
    <>
      <section className="hero">
        <div className="hero__inner shell">
          <div className="hero__copy">
            <span className="eyebrow eyebrow--gold"><i className="status-dot" /> SEZON {season?.id ?? '2026'} · 24 KASIM – 31 OCAK</span>
            <h1 className="h1">Ağacını kur.<br />Işıklarını yak.<br /><em className="text-gold">Mektuplar</em> yılbaşı gecesi açılsın.</h1>
            <p className="lead">Gerçek 3D yılbaşı ağacını süsle, tek bağlantıyla paylaş. Sevdiklerin dallarına süs assın, mühürlü mektup ve hediye bıraksın — hepsi yeni yılın ilk saniyesinde, aynı anda açılır.</p>
            <div className="hero__actions">
              <Link to={cta} className="btn btn--gold btn--lg" onPointerEnter={() => void preloadEngine().catch(() => {})} onFocus={() => void preloadEngine().catch(() => {})}>{ctaText} <span aria-hidden="true">→</span></Link>
              <Link to="/discover" className="btn btn--secondary btn--lg">Ağaçları keşfet</Link>
            </div>
            {season && season.phase === 'open' && <Countdown target={season.unlockAt} />}
            {reveal && <p className="muted" style={{ margin: 0 }}>Mühürler açıldı ✦ Mektuplarını ve hediyelerini 31 Ocak’a kadar okuyabilirsin. Yeni ağaçlar 24 Kasım’da yeniden kurulur.</p>}
            <div className="hero__meta"><span>GERÇEK 3D</span><span>MÜHÜRLÜ MEKTUPLAR</span><span>YILBAŞI SÜRPRİZİ</span><span>HER CİHAZDA</span></div>
          </div>
          <div className={`hero__stage ${liveReady ? 'is-live' : ''}`}>
            <picture className="hero__still">
              <source media="(max-width: 760px)" srcSet={heroUrl('hero-tall')} />
              <img src={heroUrl('hero-wide')} alt="Işıklar, süsler ve hediyelerle dolu, kutup ışıkları altında 3D bir yılbaşı ağacı" fetchPriority="high" />
            </picture>
            {live && (
              <div className="hero__live" onPointerDown={() => setLiveReady(true)}>
                <TreeStage state={showcase} label="Canlı 3D vitrin ağacı: sürükleyerek çevir" intro onViewer={(v) => { if (v) setTimeout(() => setLiveReady(true), 900); }} />
              </div>
            )}
          </div>
        </div>
        <div className="hero__fade" />
      </section>

      <section className="section shell season-strip" aria-label="Sezon takvimi">
        {[
          ['24 KASIM', 'Sezon açılır', 'Ağaçlar kurulur, bağlantılar paylaşılır; süs, mektup ve hediyeler toplanır.'],
          ['1 OCAK · 00:00', 'Mühürler açılır', 'Tüm mektuplar ve hediyeler gece yarısı, herkes için aynı anda açılır.'],
          ['31 OCAK', 'Sezon kapanır', 'Site gelecek sezona kadar dinlenir; verilerini istediğin an indirebilirsin.'],
        ].map(([d, t, p]) => <article key={d} className="glass season-strip__item"><span className="mono">{d}</span><b>{t}</b><p>{p}</p></article>)}
      </section>

      <section className="section shell" id="nasil">
        <div className="section-head"><div><span className="eyebrow">01 / NASIL ÇALIŞIR</span><h2 className="h2" style={{ marginTop: 12 }}>Üç adımda bir yılbaşı geleneği.</h2></div><p>Kurulumu bir dakikadan kısa sürer. Gerisini sevdiklerin halleder; sen yalnızca 1 Ocak’ı beklersin.</p></div>
        <div className="steps">
          {[
            ['01 · KUR', 'Ağacını kur', 'Ağaç modelini, sahneyi ve tepe süsünü seç. Gizliliğini sen belirle: herkese açık, bağlantıyla ya da özel.'],
            ['02 · PAYLAŞ', 'Bağlantını paylaş', 'Tek bağlantı yeter. Arkadaşların ücretsiz hesaplarıyla giriş yapıp ağacına süs asar, not, mektup ve hediye bırakır.'],
            ['03 · AÇ', 'Yılbaşında aç', 'Mektuplar mühürlü bekler. 1 Ocak 00:00’da mühürler kırılır, zarflar tek tek açılır.'],
          ].map(([n, t, d]) => (
            <article key={n} className="step glass card--hover"><span className="step__n">{n}</span><h3>{t}</h3><p>{d}</p></article>
          ))}
        </div>
      </section>

      <section className="section shell">
        <div className="section-head"><div><span className="eyebrow">02 / SAHNELER</span><h2 className="h2" style={{ marginTop: 12 }}>Her ağacın kendi gecesi var.</h2></div><p>Sahneler yalnızca arka plan değil: her birinin kendi ışığı, sisi, parçacıkları ve havası var. Sezon boyunca yeni sahneler açılıyor.</p></div>
        <div className="grid-3">
          {SCENES.map((s) => (
            <article key={s.id} className="glass card--hover scene-card" style={{ padding: 10 }}>
              <span className="scene-card__art"><ItemThumb id={s.id} alt={`${s.name} sahnesi`} scene /></span>
              <div className="row between" style={{ padding: '14px 8px 6px' }}>
                <div><h3 className="h3">{s.name}</h3><p className="muted" style={{ margin: '4px 0 0', fontSize: 13 }}>{s.theme.mood}</p></div>
                {s.access !== 'free' && <span className="badge badge--gold">Deluxe</span>}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="section shell">
        <div className="grid-2 glass" style={{ padding: 'clamp(22px, 4vw, 44px)', alignItems: 'center', gap: 32 }}>
          <div className="stack" style={{ gap: 18 }}>
            <span className="eyebrow eyebrow--gold">03 / MÜHÜRLÜ MEKTUPLAR</span>
            <h2 className="h2">Saatini ileri almak işe yaramaz.</h2>
            <p className="lead" style={{ margin: 0 }}>Yılbaşına kadar mektupları kimse okuyamaz, ağacın sahibi bile. Telefonunun saatini ileri almak da işe yaramaz: mühürler herkes için aynı anda, İstanbul saatiyle gece yarısı kırılır.</p>
            <ol className="seal-steps" aria-label="Bir mektubun yolculuğu">
              <li><b>Mühürlenir</b><span>Mektup yazıldığı anda zarfa girer ve mühürlenir.</span></li>
              <li><b>Bekler</b><span>Yılbaşına kadar ağacın dalında, açılmadan bekler.</span></li>
              <li><b>Açılır</b><span>1 Ocak 00:00’da mühür kırılır; mektubu yalnızca ağacın sahibi okur.</span></li>
            </ol>
            <button className="btn btn--secondary" style={{ justifySelf: 'start' }} onClick={() => setOpened((o) => !o)}>{opened ? 'Zarfı kapat' : 'Örnek zarfı aç'}</button>
          </div>
          <Envelope open={opened} seal="V">Sevgili Elif, bu yıl da ışığın hep yanında olsun. Yeni yılın ilk mektubu senden yana. — Deniz</Envelope>
        </div>
      </section>

      <section className="section shell">
        <div className="section-head"><div><span className="eyebrow">04 / ÖZELLİKLER</span><h2 className="h2" style={{ marginTop: 12 }}>Küçük bir uygulama değil, bir gelenek.</h2></div></div>
        <div className="grid-auto">
          {[
            ['🌲', 'Gerçek 3D editör', 'Süsü ağacın dalına dokunduğun yere as; sürükle, döndür, ölçekle, geri al.'],
            ['✉️', 'Not, mektup ve hediye', 'Kısa notlar, uzun mektuplar ya da ağacın dibine kartlı bir hediye kutusu.'],
            ['🎁', 'Hediye açılışı', '1 Ocak’ta kurdeleler çözülür, kutular tek tek açılır.'],
            ['🦉', 'Pırıl', 'Ağacına gelen her mektupla büyüyen kar baykuşu: atkı, bere, fener, taç.'],
            ['❄', 'Kar taneleri', 'Ağaçları süsledikçe biriken sezon parası; özel süsleri açar. Parayla satılmaz.'],
            ['👥', 'Arkadaşlar', 'Kullanıcı adıyla ekle; yalnızca arkadaşlara açık ağaçlar kur.'],
            ['🏆', 'Top 100', 'Sezonun en çok süslenen herkese açık ağaçları.'],
            ['📸', 'Hikâye görseli', 'Ağacını tek dokunuşla dikey hikâye görseline dönüştür.'],
            ['🔒', 'Gizlilik senin elinde', 'Herkese açık, bağlantıyla, arkadaşlara ya da tamamen özel.'],
            ['🛡️', 'Raporla ve engelle', 'Rahatsız eden göndereni tek dokunuşla engelle.'],
            ['✨', 'Premium Deluxe', 'Tüm premium ağaçlar, sahneler, süsler ve reklamsız deneyim.'],
            ['🧾', 'Verin senin', 'Tüm verilerini tek tıkla indir, hesabını istediğin an sil.'],
          ].map(([i, t, d]) => (
            <article key={t} className="glass card card--hover"><div style={{ fontSize: 24 }} aria-hidden="true">{i}</div><h3 className="h3" style={{ margin: '14px 0 8px' }}>{t}</h3><p className="muted" style={{ margin: 0, fontSize: 13.5 }}>{d}</p></article>
          ))}
        </div>
      </section>

      <section className="section shell">
        <div className="glass card--gold" style={{ padding: 'clamp(24px, 4vw, 48px)', display: 'grid', gap: 18, textAlign: 'center', justifyItems: 'center' }}>
          <span className="eyebrow eyebrow--gold">05 / PREMIUM</span>
          <h2 className="h2">Ağacına biraz <span className="text-gold display" style={{ fontStyle: 'italic' }}>altın</span> ekle.</h2>
          <p className="lead" style={{ maxWidth: 620, margin: 0 }}>Premium Deluxe ile her şey açılır: Altın Miras ağacı, Altın Saat ve Şeker Diyarı sahneleri, özel süsler ve reklamsız deneyim. İstersen yalnızca sevdiğin tek bir premium süsü de alabilirsin.</p>
          <div className="row" style={{ justifyContent: 'center' }}><Link to="/premium" className="btn btn--gold">Premium’u incele</Link><span className="muted" style={{ fontSize: 13 }}>Ödemeler şu an kapalı</span></div>
        </div>
      </section>

      <section className="section shell shell--narrow faq" id="sss">
        <span className="eyebrow">06 / SIK SORULANLAR</span>
        <h2 className="h2" style={{ margin: '12px 0 18px' }}>Merak ettiklerin</h2>
        {[
          ['Mektupları 1 Ocak’tan önce okuyabilir miyim?', 'Hayır, kimse okuyamaz, sen de. Mektuplar yılbaşı gecesi 00:00’da (İstanbul saatiyle) hep birlikte açılır.'],
          ['Mesaj bırakmak için hesap gerekiyor mu?', 'Evet. Herkes ücretsiz bir hesapla giriş yapar; böylece her mektubun kimden geldiği bellidir ve ağaçlar güvende kalır. Kayıt bir dakikadan kısa sürer.'],
          ['Ağacım kimlere görünür?', 'Herkese açık ağaçlar Keşfet’te listelenebilir. “Bağlantıyla” seçeneğinde yalnızca bağlantıyı bilenler, “Arkadaşlar” seçeneğinde yalnızca arkadaşların görür. Özel ağacı yalnızca sen görürsün.'],
          ['Ağacıma mektup gelince haberim olur mu?', 'Evet. İzin verirsen tarayıcı bildirimi gelir (Ayarlar → Bildirimler); 1 Ocak 00:00’da da “Mektupların açıldı” bildirimi ve e-postası gönderilir. iPhone’da bildirimler, site Ana Ekran’a eklenince çalışır.'],
          ['Rahatsız edici bir mesaj gelirse?', 'Mesajı gizleyebilir, silebilir, raporlayabilir ve göndereni engelleyebilirsin. Engellenen kişi ağaçlarına yeniden mesaj bırakamaz.'],
          ['Premium nasıl çalışıyor?', 'Premium Deluxe bir aboneliktir ve sitedeki tüm premium içeriği açar. Tekil premium ürünler bir kez satın alınır ve hesabında kalır. Ödemeler şu an kapalıdır; açıldığında güvenli bir ödeme sağlayıcısı aracılığıyla alınır.'],
          ['Verilerimi silebilir miyim?', 'Evet. Ayarlar → Gizlilik ve veri bölümünden tüm verilerini indirebilir ya da hesabını kalıcı olarak silebilirsin.'],
        ].map(([q, a]) => (<details key={q}><summary>{q}</summary><p>{a}</p></details>))}
      </section>

      <section className="section shell" style={{ textAlign: 'center' }}>
        <h2 className="h2 display" style={{ fontStyle: 'italic', fontWeight: 500 }}>Bu yıl ağacın boş kalmasın.</h2>
        <div className="row" style={{ justifyContent: 'center', marginTop: 22 }}><Link to={cta} className="btn btn--gold btn--lg">{reveal ? 'Mektuplarını aç' : 'Hemen başla'}</Link></div>
      </section>
    </>
  );
}

export function Discover() {
  useTitle('Keşfet');
  const { session } = useSession();
  const { open } = useSeason();
  const [sort, setSort] = useState<'new' | 'popular'>('new');
  const [page, setPage] = useState(1);
  const state = useAsync(() => api<{ items: TreeSummary[]; pageSize: number }>('GET', `/trees/discover?sort=${sort}&page=${page}`), [sort, page]);
  return (
    <div className="page shell">
      <PageHead eyebrow="KEŞFET" title="Topluluğun ağaçları">
        <div className="segmented" role="group" aria-label="Sıralama">
          <button aria-pressed={sort === 'new'} onClick={() => { setSort('new'); setPage(1); }}>En yeni</button>
          <button aria-pressed={sort === 'popular'} onClick={() => { setSort('popular'); setPage(1); }}>En çok süslenen</button>
        </div>
        <Link to="/top" className="btn btn--ghost btn--sm">🏆 Top 100</Link>
      </PageHead>
      {state.error && <ErrorState text={state.error.message} onRetry={state.reload} />}
      {state.loading && <div className="grid-auto">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton" style={{ height: 300 }} />)}</div>}
      {state.data && !state.data.items.length && <EmptyState icon="🌌" title="Henüz herkese açık ağaç yok" text="İlk ağacı sen kur; sezonun ilk ışığı senden yansın." action={open ? <Link to={session?.user ? '/trees/new' : '/register'} className="btn btn--gold">Ağacını kur</Link> : undefined} />}
      {state.data && state.data.items.length > 0 && <div className="grid-auto">{state.data.items.map((t) => <TreeCard key={t.id} tree={t} to={`/t/${t.slug}`} />)}</div>}
      {state.data && (page > 1 || state.data.items.length >= state.data.pageSize) && (
        <div className="pager"><button className="btn btn--ghost btn--sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>← Önceki</button><span>{page}</span><button className="btn btn--ghost btn--sm" disabled={state.data.items.length < state.data.pageSize || page >= 5} onClick={() => setPage((p) => p + 1)}>Sonraki →</button></div>
      )}
    </div>
  );
}

export function Top100() {
  useTitle('Top 100');
  const { session } = useSession();
  const { open } = useSeason();
  const state = useAsync(() => api<{ items: TreeSummary[]; seasonId: string }>('GET', '/trees/top'), []);
  const items = state.data?.items ?? [];
  return (
    <div className="page shell">
      <PageHead eyebrow={`SEZON ${state.data?.seasonId ?? ''} · TOP 100`} gold title={<>Sezonun en <em className="text-gold display">parlak</em> ağaçları</>}>
        <Link to="/discover" className="btn btn--ghost btn--sm">Tümünü keşfet</Link>
      </PageHead>
      <p className="muted" style={{ marginTop: -12 }}>Sıralama herkese açık ağaçlardaki süs sayısına göre; eşitlikte ziyaret sayısı belirler. Liste birkaç dakikada bir yenilenir.</p>
      {state.error && <ErrorState text={state.error.message} onRetry={state.reload} />}
      {state.loading && <div className="skeleton" style={{ height: 420 }} />}
      {state.data && !items.length && <EmptyState icon="🏆" title="Liste henüz boş" text="Herkese açık bir ağaç kur ve bağlantını paylaş; ilk süsle birlikte listede yerini al." action={open ? <Link to={session?.user ? '/trees/new' : '/register'} className="btn btn--gold">Ağacını kur</Link> : undefined} />}
      {items.length > 0 && (
        <>
          <div className="podium">{items.slice(0, 3).map((t, i) => <TreeCard key={t.id} tree={t} rank={i + 1} to={`/t/${t.slug}`} />)}</div>
          <ol className="ranking glass">
            {items.slice(3).map((t, i) => (
              <li key={t.id}>
                <span className="ranking__n mono">#{i + 4}</span>
                <span className="ranking__art"><ItemThumb id={t.sceneId} alt="" scene /></span>
                <Link to={`/t/${t.slug}`} className="ranking__title"><b>{t.title}</b><small className="muted">{t.owner?.displayName ?? ''}</small></Link>
                <span className="tree-card__stats"><span>✦ {t.stats.ornaments}</span><span>◉ {t.stats.views}</span></span>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  );
}

/** Sezon kapalıyken (1 Şubat – 23 Kasım) tüm site bu sayfayı gösterir; API sunucusu uyandırılmaz. */
export function ClosedSeason() {
  useTitle('Sezon dinleniyor');
  const { season } = useSeason();
  return (
    <div className="closed">
      <div className="closed__moon" aria-hidden="true" />
      <div className="shell shell--narrow closed__inner">
        <span className="eyebrow eyebrow--gold">SEZON {season?.id ?? ''} TAMAMLANDI</span>
        <h1 className="h1 display" style={{ fontStyle: 'italic', fontWeight: 500 }}>Ağaçlar dinleniyor.</h1>
        <p className="lead">Vela Glow Tree yalnızca yılbaşı sezonunda açık: <b>24 Kasım</b>’da ışıklar yeniden yanar, <b>1 Ocak 00:00</b>’da mühürler açılır, <b>31 Ocak</b>’ta sezon kapanır. Böylece her yıl taze bir gelenek başlar.</p>
        {season && <Countdown target={season.nextOpensAt} label="Yeni sezon açılıyor" />}
        <div className="row" style={{ justifyContent: 'center' }}>
          <Link to="/login" className="btn btn--secondary">Hesabım · verilerimi indir</Link>
          <Link to="/legal/retention" className="btn btn--ghost">Veriler ne oluyor?</Link>
        </div>
        {season && <p className="muted mono" style={{ fontSize: 11, letterSpacing: '.12em' }}>SONRAKİ AÇILIŞ · {formatDate(season.nextOpensAt).toUpperCase()}</p>}
      </div>
    </div>
  );
}

// ── Yasal metinler: Markdown'dan güvenli React (innerHTML yok) ─────
const DOCS: Record<string, { title: string; body: string }> = {
  terms: { title: 'Kullanım Koşulları', body: terms },
  privacy: { title: 'Gizlilik Politikası', body: privacy },
  kvkk: { title: 'KVKK Aydınlatma Metni', body: kvkk },
  cookies: { title: 'Çerez Politikası', body: cookies },
  refunds: { title: 'İade ve İptal Politikası', body: refunds },
  community: { title: 'Topluluk Kuralları', body: community },
  retention: { title: 'Veri Saklama ve Silme', body: retention },
};

// İşletmeci kimliği: marka adı (varsayılan LenstedReal) ve iletişim e-postası. Adres isteğe bağlıdır;
// verilmediyse sayfalarda hiç görünmez (yer tutucu yazı da çıkmaz).
const identity = (email: string) => [PUBLIC.LEGAL_NAME || 'LenstedReal', PUBLIC.LEGAL_ADDRESS, email].filter(Boolean).join(' · ');

function fill(text: string) {
  const legalEmail = PUBLIC.LEGAL_EMAIL || PUBLIC.SUPPORT_EMAIL;
  const kvkkEmail = PUBLIC.KVKK_EMAIL || PUBLIC.SUPPORT_EMAIL;
  const v: Record<string, string> = {
    APP_NAME: PUBLIC.APP_NAME,
    APP_URL: PUBLIC.APP_URL,
    LEGAL_NAME: PUBLIC.LEGAL_NAME || 'LenstedReal',
    LEGAL_EMAIL: legalEmail,
    KVKK_EMAIL: kvkkEmail,
    SUPPORT_EMAIL: PUBLIC.SUPPORT_EMAIL,
    IDENTITY: identity(legalEmail),
    KVKK_IDENTITY: identity(kvkkEmail),
  };
  return text.replace(/\{\{(\w+)\}\}/g, (_m, k: string) => v[k] ?? '');
}

function inline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<strong key={`${key}-${i++}`}>{m[1]}</strong>);
    else if (m[2] && m[3]) {
      const href = m[3];
      out.push(href.startsWith('/') ? <Link key={`${key}-${i++}`} to={href}>{m[2]}</Link> : <a key={`${key}-${i++}`} href={/^(https?:|mailto:)/.test(href) ? href : '#'} rel="noopener noreferrer">{m[2]}</a>);
    }
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function Markdown({ source }: { source: string }) {
  const blocks: ReactNode[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) blocks.push(<ul key={`ul${blocks.length}`}>{list.map((li, i) => <li key={i}>{inline(li, `li${blocks.length}-${i}`)}</li>)}</ul>);
    list = [];
  };
  fill(source).split('\n').forEach((raw, idx) => {
    const line = raw.trimEnd();
    if (line.startsWith('- ')) { list.push(line.slice(2)); return; }
    flush();
    if (!line.trim()) return;
    if (line.startsWith('### ')) blocks.push(<h3 key={idx}>{inline(line.slice(4), `h${idx}`)}</h3>);
    else if (line.startsWith('## ')) blocks.push(<h2 key={idx}>{inline(line.slice(3), `h${idx}`)}</h2>);
    else if (line.startsWith('# ')) blocks.push(<h1 key={idx}>{inline(line.slice(2), `h${idx}`)}</h1>);
    else blocks.push(<p key={idx}>{inline(line, `p${idx}`)}</p>);
  });
  flush();
  return <>{blocks}</>;
}

export function Legal({ doc }: { doc: string }) {
  const entry = DOCS[doc];
  useTitle(entry?.title ?? 'Yasal');
  if (!entry) return <NotFound />;
  return (
    <div className="page shell legal">
      <nav className="legal__toc glass" aria-label="Yasal belgeler">
        {Object.entries(DOCS).map(([k, d]) => <Link key={k} to={`/legal/${k}`} aria-current={k === doc ? 'page' : undefined}>{d.title}</Link>)}
      </nav>
      <article className="prose glass"><Markdown source={entry.body} /></article>
    </div>
  );
}

export function NotFound() {
  useTitle('Sayfa bulunamadı');
  return (
    <div className="page shell shell--narrow">
      <EmptyState icon="🕯️" title="Bu dal boş" text="Aradığın sayfa taşınmış, silinmiş ya da hiç var olmamış olabilir. Özel ağaçlar yalnızca sahiplerine görünür." action={<Link to="/" className="btn btn--primary">Ana sayfaya dön</Link>} />
    </div>
  );
}
