// "Işık ağacı": yükleme ekranı, landing ve ağaç sayfasının ortak sinematik katmanı.
// Gerçek perspektif izdüşümüyle dönen bir koni sarmalı, bokeh, kar ve yıldız.
// WebGL olmayan cihazlarda da çalışan 2D yedek görünüm budur.

export interface Ornament {
  id: string;
  x: number; // dünya koordinatı (ağaç yüksekliği ≈ 2.4)
  y: number;
  z: number;
  color: string;
  label?: string;
}

export interface LightTreeOptions {
  canvas: HTMLCanvasElement;
  palette?: string[];
  glow?: string;
  density?: number;
  progress?: number; // 0..1 — ışıklar alttan üste yanar
  intro?: boolean;
  onHover?: (o: Ornament | null, x: number, y: number) => void;
  onSelect?: (o: Ornament) => void;
}

interface Light {
  x: number; y: number; z: number; u: number; color: number; size: number; phase: number; speed: number; sx: number; sy: number; sz: number;
}

const DEFAULT_PALETTE = ['#ffd36b', '#ffb04d', '#ff7a6b', '#7ff5d0', '#55e7ff', '#fff4d6'];

function sprite(color: string, size = 64): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grd = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.12, color);
  grd.addColorStop(0.38, color + '55');
  grd.addColorStop(1, color + '00');
  g.fillStyle = grd;
  g.fillRect(0, 0, size, size);
  return c;
}

export function createLightTree(opts: LightTreeOptions) {
  const canvas = opts.canvas;
  const ctx = canvas.getContext('2d', { alpha: true }) as CanvasRenderingContext2D;
  const reduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const small = Math.min(innerWidth, innerHeight) < 700;
  let palette = opts.palette?.length ? opts.palette : DEFAULT_PALETTE;
  let sprites = palette.map((c) => sprite(c));
  let glow = opts.glow ?? '#ffc861';
  let progress = opts.progress ?? 1;
  let ornaments: Ornament[] = [];
  let ornamentSprites = new Map<string, HTMLCanvasElement>();
  let hovered: Ornament | null = null;
  let density = (opts.density ?? 1) * (small ? 0.55 : 1);
  let lights: Light[] = [];
  const H = 2.4;
  const R = 0.98;
  const start = performance.now();
  let raf = 0;
  let running = true;
  let ignitedAt = 0;
  let w = 0;
  let h = 0;
  let dpr = 1;
  let frameAvg = 16;
  let projected: Array<{ o: Ornament; x: number; y: number; r: number }> = [];

  function build() {
    const n = Math.round(380 * density);
    const strands = 6;
    lights = [];
    for (let i = 0; i < n; i++) {
      const strand = i % strands;
      const u = Math.pow(Math.random(), 0.82);
      const onStrand = i % 4 !== 0;
      const angle = onStrand ? u * 9.5 * Math.PI * 2 + (strand / strands) * Math.PI * 2 : Math.random() * Math.PI * 2;
      const r = R * (1 - u) * (onStrand ? 1 : Math.sqrt(Math.random()) * 0.92) + 0.015;
      const y = u * H * 0.94;
      const theta = Math.random() * Math.PI * 2;
      const rr = 1.6 + Math.random() * 1.4;
      lights.push({
        x: Math.cos(angle) * r, y, z: Math.sin(angle) * r, u,
        color: Math.floor(Math.random() * palette.length),
        size: (onStrand ? 0.9 : 0.55) * (0.7 + Math.random() * 0.6),
        phase: Math.random() * Math.PI * 2,
        speed: 0.6 + Math.random() * 1.8,
        sx: Math.cos(theta) * rr, sy: H * 0.5 + (Math.random() - 0.5) * 2.4, sz: Math.sin(theta) * rr,
      });
    }
  }

  const snow = Array.from({ length: small ? 70 : 140 }, () => ({ x: Math.random(), y: Math.random(), s: 0.4 + Math.random() * 1.6, v: 0.02 + Math.random() * 0.05, d: Math.random() * Math.PI * 2 }));
  const bokeh = Array.from({ length: small ? 8 : 14 }, () => ({ x: Math.random(), y: Math.random() * 0.85, r: 30 + Math.random() * 90, c: Math.floor(Math.random() * 6), v: (Math.random() - 0.5) * 0.004, a: 0.05 + Math.random() * 0.08 }));

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(devicePixelRatio || 1, small ? 1.5 : 1.75);
    w = Math.max(1, rect.width);
    h = Math.max(1, rect.height);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  const ease = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

  function drawStar(cx: number, cy: number, size: number, t: number, power: number) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, size * 7);
    halo.addColorStop(0, `rgba(255,236,180,${0.55 * power})`);
    halo.addColorStop(0.4, `rgba(255,200,97,${0.18 * power})`);
    halo.addColorStop(1, 'rgba(255,200,97,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(cx - size * 7, cy - size * 7, size * 14, size * 14);
    ctx.translate(cx, cy);
    ctx.rotate(Math.sin(t * 0.4) * 0.08);
    for (let i = 0; i < 4; i++) {
      ctx.rotate(Math.PI / 4);
      const len = size * (i % 2 ? 3.2 : 5.5) * (0.85 + Math.sin(t * 2 + i) * 0.15);
      const grd = ctx.createLinearGradient(-len, 0, len, 0);
      grd.addColorStop(0, 'rgba(255,240,200,0)');
      grd.addColorStop(0.5, `rgba(255,244,214,${0.7 * power})`);
      grd.addColorStop(1, 'rgba(255,240,200,0)');
      ctx.fillStyle = grd;
      ctx.fillRect(-len, -0.6, len * 2, 1.2);
    }
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
      const rad = i % 2 ? size * 0.45 : size;
      ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
    }
    ctx.closePath();
    ctx.fillStyle = `rgba(255,226,150,${power})`;
    ctx.fill();
    ctx.restore();
  }

  function frame(now: number) {
    if (!running) return;
    const t0 = performance.now();
    const t = (now - start) / 1000;
    ctx.clearRect(0, 0, w, h);
    const intro = opts.intro ? ease((t - 0.1) / 2.2) : 1;
    const rot = reduced ? 0.6 : t * 0.22;
    const cx = w / 2;
    const base = h * 0.86;
    const scale = Math.min(h * 0.33, w * 0.42);
    const cam = 3.4;
    const project = (x: number, y: number, z: number) => {
      const rx = x * Math.cos(rot) - z * Math.sin(rot);
      const rz = x * Math.sin(rot) + z * Math.cos(rot);
      const f = cam / (cam - rz);
      return { x: cx + rx * scale * f, y: base - y * scale * f * 0.98, f, depth: rz };
    };

    ctx.globalCompositeOperation = 'lighter';
    for (const b of bokeh) {
      if (!reduced) b.x = (b.x + b.v + 1) % 1;
      const s = sprites[b.c % sprites.length] as HTMLCanvasElement;
      ctx.globalAlpha = b.a;
      ctx.drawImage(s, b.x * w - b.r, b.y * h - b.r, b.r * 2, b.r * 2);
    }

    const ground = ctx.createRadialGradient(cx, base + 6, 0, cx, base + 6, scale * 1.4);
    ground.addColorStop(0, glow + '40');
    ground.addColorStop(1, glow + '00');
    ctx.globalAlpha = 0.9 * intro;
    ctx.fillStyle = ground;
    ctx.beginPath();
    ctx.ellipse(cx, base + 6, scale * 1.4, scale * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();

    for (const l of lights) {
      const lit = l.u <= progress + 0.02 ? 1 : 0.08;
      const k = opts.intro ? ease((t - 0.2 - l.u * 1.4) / 1.6) : 1;
      const x = l.sx + (l.x - l.sx) * k;
      const y = l.sy + (l.y - l.sy) * k;
      const z = l.sz + (l.z - l.sz) * k;
      const p = project(x, y, z);
      const tw = reduced ? 0.85 : 0.6 + 0.4 * Math.sin(t * l.speed + l.phase);
      const size = (7 + 9 * l.size) * p.f * (0.65 + 0.35 * tw) * (small ? 0.8 : 1);
      ctx.globalAlpha = Math.max(0.05, (0.35 + 0.65 * ((p.depth + 1.2) / 2.4))) * lit * (0.25 + 0.75 * k);
      ctx.drawImage(sprites[l.color % sprites.length] as HTMLCanvasElement, p.x - size, p.y - size, size * 2, size * 2);
    }

    projected = [];
    for (const o of ornaments) {
      const p = project(o.x, o.y, o.z);
      const r = 9 * p.f * (hovered?.id === o.id ? 1.5 : 1);
      let s = ornamentSprites.get(o.color);
      if (!s) {
        s = sprite(o.color, 96);
        ornamentSprites.set(o.color, s);
      }
      ctx.globalAlpha = 0.55 + 0.45 * ((p.depth + 1.2) / 2.4);
      ctx.drawImage(s, p.x - r * 2.2, p.y - r * 2.2, r * 4.4, r * 4.4);
      projected.push({ o, x: p.x, y: p.y, r: r * 1.6 });
    }

    ctx.globalAlpha = 1;
    const top = project(0, H * 0.985, 0);
    const starPower = progress >= 1 ? (ignitedAt ? Math.min(1, (now - ignitedAt) / 600 + 0.35) : 0.85) * intro : 0.15;
    drawStar(top.x, top.y - 4, (small ? 9 : 13) * (1 + (ignitedAt ? Math.max(0, 1 - (now - ignitedAt) / 900) * 0.8 : 0)), t, starPower);

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffffff';
    for (const f of snow) {
      if (!reduced) {
        f.y += f.v * 0.016 * (0.5 + f.s * 0.4);
        f.x += Math.sin(t * 0.6 + f.d) * 0.00025;
        if (f.y > 1.02) { f.y = -0.02; f.x = Math.random(); }
      }
      ctx.globalAlpha = 0.25 + f.s * 0.22;
      ctx.beginPath();
      ctx.arc(f.x * w, f.y * h, f.s, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    const spent = performance.now() - t0;
    frameAvg = frameAvg * 0.95 + spent * 0.05;
    if (frameAvg > 14 && density > 0.35 && t > 2) {
      density *= 0.75;
      build();
      frameAvg = 10;
    }
    if (reduced && t > 0.5 && !opts.onHover) return;
    raf = requestAnimationFrame(frame);
  }

  function pick(ev: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    const x = ev.clientX - rect.left;
    const y = ev.clientY - rect.top;
    let best: Ornament | null = null;
    let bestD = Infinity;
    for (const p of projected) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < Math.max(p.r, 14) && d < bestD) { best = p.o; bestD = d; }
    }
    return { best, x, y };
  }

  const onMove = (ev: PointerEvent) => {
    const { best, x, y } = pick(ev);
    if (best?.id !== hovered?.id) {
      hovered = best;
      canvas.style.cursor = best ? 'pointer' : '';
    }
    opts.onHover?.(best, x, y);
  };
  const onDown = (ev: PointerEvent) => {
    const { best } = pick(ev);
    if (best) opts.onSelect?.(best);
  };
  if (opts.onHover || opts.onSelect) {
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerdown', onDown);
  }

  const onVisibility = () => {
    if (document.hidden) cancelAnimationFrame(raf);
    else if (running) raf = requestAnimationFrame(frame);
  };
  document.addEventListener('visibilitychange', onVisibility);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  ro?.observe(canvas);
  resize();
  build();
  raf = requestAnimationFrame(frame);

  return {
    setProgress(p: number) { progress = Math.max(0, Math.min(1, p)); },
    ignite() { progress = 1; ignitedAt = performance.now(); },
    setPalette(next: string[], nextGlow?: string) {
      palette = next.length ? next : DEFAULT_PALETTE;
      sprites = palette.map((c) => sprite(c));
      if (nextGlow) glow = nextGlow;
      for (const l of lights) l.color = Math.floor(Math.random() * palette.length);
    },
    setOrnaments(list: Ornament[]) { ornaments = list; },
    destroy() {
      running = false;
      cancelAnimationFrame(raf);
      ro?.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerdown', onDown);
    },
  };
}

export type LightTree = ReturnType<typeof createLightTree>;
