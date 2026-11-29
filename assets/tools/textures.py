"""Prosedürel dokular (PIL + numpy): iğne yaprak dalları, kabuk, kar, buz, ahşap,
kilim desenli halı, hediye kâğıtları, örgü, sahne ortam haritaları."""
from __future__ import annotations

import io
import math
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def png(img: Image.Image) -> bytes:
    b = io.BytesIO(); img.save(b, 'PNG', optimize=True); return b.getvalue()


def jpg(img: Image.Image, q=86) -> bytes:
    b = io.BytesIO(); img.convert('RGB').save(b, 'JPEG', quality=q, optimize=True, progressive=True); return b.getvalue()


def noise(w, h, scale=8, octaves=4, seed=0):
    rng = np.random.default_rng(seed)
    out = np.zeros((h, w), np.float32); amp = 1.0; total = 0.0
    for o in range(octaves):
        gw, gh = max(2, int(w / scale * 2 ** o) + 1), max(2, int(h / scale * 2 ** o) + 1)
        g = Image.fromarray((rng.random((gh, gw)) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)
        out += np.asarray(g, np.float32) / 255 * amp; total += amp; amp *= 0.5
    return out / total


def mix(c1, c2, t):
    t = np.clip(t, 0, 1)[..., None]
    return np.asarray(c1, np.float32) * (1 - t) + np.asarray(c2, np.float32) * t


def hex2rgb(h):
    h = h.lstrip('#'); return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))

# ── İğne yaprak dal spreyi (alfa maskeli kart dokusu) ────────────────

NEEDLE_STYLES = {
    'fir': dict(dark='#0f3321', light='#2f7a4c', twig='#4a3322', needle=0.026, density=1.0, width=2, tip=None, tip_p=0.0),
    'spruce': dict(dark='#12352f', light='#3f7d6a', twig='#4b3b2c', needle=0.024, density=1.05, width=2, tip='#eef5fa', tip_p=0.42),
    'silver': dict(dark='#26444b', light='#9cc0c4', twig='#5a4a3a', needle=0.05, density=0.7, width=2, tip='#d8eaec', tip_p=0.18),
    'aurora': dict(dark='#0c3048', light='#5fe8f0', twig='#2a4a6a', needle=0.028, density=0.95, width=2, tip='#c4b2ff', tip_p=0.35),
    'golden': dict(dark='#173320', light='#3f6f3c', twig='#5a3d1a', needle=0.026, density=1.0, width=2, tip='#f6c661', tip_p=0.3),
}


def needle_spray(style='fir', size=512, seed=1):
    """Gerçekçi dal spreyi: ana sap, yan dallar ve sık iğneler. Sap soldan (u=0) sağa uzanır."""
    st = NEEDLE_STYLES[style]
    W = size * 2
    img = Image.new('RGBA', (W, W), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    rnd = random.Random(seed)
    dark, light, twig = hex2rgb(st['dark']), hex2rgb(st['light']), hex2rgb(st['twig'])
    tip = hex2rgb(st['tip']) if st['tip'] else None
    nl = st['needle'] * W
    stroke = st['width'] * 2

    def needles_along(x0, y0, x1, y1, scale, shade):
        length = math.hypot(x1 - x0, y1 - y0)
        ang = math.atan2(y1 - y0, x1 - x0)
        step = max(2.0, 3.2 / st['density'])
        n = int(length / step)
        for i in range(n):
            t = i / max(n, 1)
            x = x0 + (x1 - x0) * t; y = y0 + (y1 - y0) * t
            for side in (1, -1):
                a = ang + side * math.radians(rnd.uniform(48, 72))
                L = nl * scale * rnd.uniform(0.8, 1.15) * (1 - 0.35 * t ** 2)
                ex, ey = x + math.cos(a) * L, y + math.sin(a) * L
                k = min(1.0, max(0.0, shade + rnd.uniform(-0.25, 0.35) + 0.25 * t))
                col = tuple(int(dark[c] * (1 - k) + light[c] * k) for c in range(3))
                d.line([(x, y), (ex, ey)], fill=col + (255,), width=stroke)
                if tip is not None and t > 0.15 and rnd.random() < st['tip_p']:
                    d.line([(x + (ex - x) * 0.55, y + (ey - y) * 0.55), (ex, ey)], fill=tip + (255,), width=stroke)
        d.line([(x0, y0), (x1, y1)], fill=twig + (255,), width=max(2, int(5 * scale)))
        # sapın üstünü örten birkaç iğne (hacim hissi)
        for i in range(int(n * 0.5)):
            t = rnd.random()
            x = x0 + (x1 - x0) * t; y = y0 + (y1 - y0) * t
            a = ang + rnd.uniform(-0.5, 0.5)
            L = nl * scale * 0.7
            k = min(1.0, shade + 0.2 + rnd.uniform(-0.2, 0.3))
            col = tuple(int(dark[c] * (1 - k) + light[c] * k) for c in range(3))
            d.line([(x, y), (x + math.cos(a) * L, y + math.sin(a) * L)], fill=col + (255,), width=stroke)

    # ana sap: soldan sağa hafif kavisli
    x0, y0 = W * 0.02, W * 0.5
    x1, y1 = W * 0.97, W * 0.5 + rnd.uniform(-W * 0.02, W * 0.02)
    sides = []
    count = int(16 * st['density']) + 4
    for i in range(count):
        t = 0.06 + 0.86 * i / count
        side = 1 if i % 2 == 0 else -1
        bx = x0 + (x1 - x0) * t; by = y0 + (y1 - y0) * t
        a = math.radians(rnd.uniform(38, 55)) * side
        L = W * 0.46 * (1 - t) ** 0.75 * rnd.uniform(0.85, 1.05)
        ex, ey = bx + math.cos(a) * L, by + math.sin(a) * L
        sides.append((bx, by, ex, ey, 0.75 + 0.25 * (1 - t), 0.15 + 0.2 * t))
    # alt katman: koyu, arkada kalan yan dallar
    for bx, by, ex, ey, sc, sh in sides:
        needles_along(bx, by, ex, ey, sc * 0.9, sh - 0.1)
        # ikincil dalcıklar
        if sc > 0.85:
            for k in range(2):
                t = 0.35 + 0.3 * k
                sx, sy = bx + (ex - bx) * t, by + (ey - by) * t
                a = math.atan2(ey - by, ex - bx) + rnd.choice((-1, 1)) * math.radians(40)
                L = math.hypot(ex - bx, ey - by) * 0.35
                needles_along(sx, sy, sx + math.cos(a) * L, sy + math.sin(a) * L, sc * 0.75, sh)
    needles_along(x0, y0, x1, y1, 1.05, 0.35)
    img = img.resize((size, size), Image.LANCZOS)
    return img


def emissive_from(img: Image.Image, strength=0.7):
    a = np.asarray(img, np.float32) / 255
    rgb = a[..., :3] * a[..., 3:4] * strength
    return Image.fromarray((np.clip(rgb, 0, 1) * 255).astype(np.uint8))

# ── Yüzey dokuları ──────────────────────────────────────────────────

def bark(w=256, h=512):
    n = noise(w, h, 24, 4, 3)
    streak = noise(w, h * 4, 6, 3, 5)[::4, :]
    v = np.clip(0.55 * n + 0.45 * streak, 0, 1)
    rgb = mix((52, 33, 22), (122, 86, 58), v)
    return Image.fromarray(rgb.astype(np.uint8))


def snow(size=512, tint=(236, 244, 252), seed=11):
    n = noise(size, size, 64, 5, seed)
    rgb = mix(np.array(tint) * 0.86, tint, n)
    rng = np.random.default_rng(seed)
    sparkles = rng.random((size, size)) > 0.9975
    rgb[sparkles] = (255, 255, 255)
    return Image.fromarray(rgb.astype(np.uint8))


def ice(size=512):
    n = noise(size, size, 80, 4, 21)
    rgb = mix((96, 150, 190), (196, 228, 246), n)
    img = Image.fromarray(rgb.astype(np.uint8))
    d = ImageDraw.Draw(img); rnd = random.Random(5)
    for _ in range(26):
        x, y = rnd.uniform(0, size), rnd.uniform(0, size)
        for _ in range(rnd.randint(3, 7)):
            nx, ny = x + rnd.uniform(-60, 60), y + rnd.uniform(-60, 60)
            d.line([(x, y), (nx, ny)], fill=(232, 246, 255), width=1); x, y = nx, ny
    return img.filter(ImageFilter.SMOOTH)


def planks(size=512, base=(120, 80, 50), seed=31):
    rnd = random.Random(seed)
    img = Image.new('RGB', (size, size)); px = np.zeros((size, size, 3), np.float32)
    rows = 6; hgt = size // rows
    grain = noise(size * 4, size, 10, 3, seed)[:, ::4]
    for r in range(rows):
        shade = rnd.uniform(0.75, 1.15)
        g = grain[r * hgt:(r + 1) * hgt]
        px[r * hgt:(r + 1) * hgt] = np.asarray(base, np.float32) * shade * (0.8 + 0.4 * g[..., None])
        px[r * hgt:r * hgt + 3] *= 0.45
    img = Image.fromarray(np.clip(px, 0, 255).astype(np.uint8))
    return img


def logs(size=512):
    px = np.zeros((size, size, 3), np.float32)
    rows = 7; hgt = size // rows
    grain = noise(size * 3, size, 12, 3, 7)[:, ::3]
    for r in range(rows):
        y = np.arange(hgt) / hgt
        prof = np.sqrt(np.clip(1 - (2 * y - 1) ** 2, 0, 1))[:, None]
        g = grain[r * hgt:(r + 1) * hgt]
        px[r * hgt:(r + 1) * hgt] = (np.array([92, 58, 34]) * (0.45 + 0.65 * prof) * (0.85 + 0.3 * g))[..., :] if False else (np.array([92, 58, 34])[None, None, :] * ((0.45 + 0.65 * prof) * (0.85 + 0.3 * g))[..., None])
    return Image.fromarray(np.clip(px, 0, 255).astype(np.uint8))


def stone(size=512):
    n = noise(size, size, 40, 4, 41)
    img = Image.fromarray(mix((70, 66, 64), (150, 142, 134), n).astype(np.uint8))
    d = ImageDraw.Draw(img)
    for y in range(0, size, 64):
        off = 0 if (y // 64) % 2 == 0 else 48
        d.line([(0, y), (size, y)], fill=(40, 36, 34), width=4)
        for x in range(-off, size, 96):
            d.line([(x, y), (x, y + 64)], fill=(40, 36, 34), width=4)
    return img.filter(ImageFilter.SMOOTH)


def kilim(size=512):
    """Geleneksel kilim motifli halı dokusu."""
    img = Image.new('RGB', (size, size), (128, 24, 36))
    d = ImageDraw.Draw(img)
    cols = [(196, 142, 60), (232, 214, 180), (40, 52, 92), (160, 40, 52)]
    for k, inset in enumerate(range(0, size // 2, 32)):
        d.rectangle([inset, inset, size - inset, size - inset], outline=cols[k % 4], width=10)
    cx = size // 2
    for r in range(4):
        s = 40 + r * 34
        d.polygon([(cx, cx - s), (cx + s, cx), (cx, cx + s), (cx - s, cx)], outline=cols[(r + 1) % 4], width=8)
    for i in range(0, size, 64):
        d.polygon([(i, 8), (i + 16, 24), (i + 32, 8)], fill=cols[0])
        d.polygon([(i, size - 8), (i + 16, size - 24), (i + 32, size - 8)], fill=cols[0])
    n = noise(size, size, 4, 2, 9)
    a = np.asarray(img, np.float32) * (0.85 + 0.25 * n[..., None])
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def knit(size=256, base=(232, 225, 212), accent=(163, 18, 43)):
    px = np.zeros((size, size, 3), np.float32)
    yy, xx = np.mgrid[0:size, 0:size]
    v = (np.sin(xx / size * math.pi * 16) * 0.5 + 0.5) * (np.cos(yy / size * math.pi * 32 + np.sin(xx / 8)) * 0.25 + 0.75)
    px[:] = mix(np.array(base) * 0.72, base, v)
    band = (yy // 32) % 4 == 1
    px[band] = mix(np.array(accent) * 0.7, accent, v[band])
    return Image.fromarray(px.astype(np.uint8))


def paper(kind, size=256):
    if kind == 'ruby_dots':
        img = Image.new('RGB', (size, size), (163, 18, 43)); d = ImageDraw.Draw(img)
        for y in range(0, size, 32):
            for x in range(0 if (y // 32) % 2 else 16, size, 32):
                d.ellipse([x - 5, y - 5, x + 5, y + 5], fill=(246, 198, 97))
    elif kind == 'gold_stripes':
        img = Image.new('RGB', (size, size), (200, 144, 44)); d = ImageDraw.Draw(img)
        for x in range(-size, size, 40):
            d.polygon([(x, 0), (x + 14, 0), (x + 14 + size, size), (x + size, size)], fill=(243, 236, 224))
    elif kind == 'pine_stripes':
        img = Image.new('RGB', (size, size), (29, 77, 53)); d = ImageDraw.Draw(img)
        for x in range(0, size, 32):
            d.rectangle([x, 0, x + 8, size], fill=(243, 236, 224))
    elif kind == 'navy_stars':
        img = Image.new('RGB', (size, size), (34, 38, 92)); d = ImageDraw.Draw(img); rnd = random.Random(3)
        for _ in range(40):
            x, y, r = rnd.uniform(0, size), rnd.uniform(0, size), rnd.uniform(4, 9)
            pts = [(x + math.cos(a) * (r if k % 2 == 0 else r * 0.45), y + math.sin(a) * (r if k % 2 == 0 else r * 0.45)) for k, a in enumerate(np.linspace(-math.pi / 2, 1.5 * math.pi, 11)[:-1])]
            d.polygon(pts, fill=(246, 198, 97))
    elif kind == 'candy':
        img = Image.new('RGB', (size, size), (255, 255, 255)); d = ImageDraw.Draw(img)
        for x in range(-size, size, 48):
            d.polygon([(x, 0), (x + 20, 0), (x + 20 + size, size), (x + size, size)], fill=(224, 71, 94))
    elif kind == 'velvet':
        n = noise(size, size, 6, 3, 2)
        # Nötr parlaklık deseni: renk malzemenin taban renginden gelir (kırmızı, bordo, yeşil…)
        img = Image.fromarray(mix((178, 178, 182), (255, 255, 255), n).astype(np.uint8))
    else:
        img = Image.new('RGB', (size, size), (200, 200, 200))
    return img


def aurora_tex(size=256):
    yy, xx = np.mgrid[0:size, 0:size] / size
    band = np.exp(-((yy - 0.5 - 0.15 * np.sin(xx * 9)) ** 2) / 0.02)
    rgb = mix((10, 40, 60), (92, 242, 176), band) * 0.6 + mix((0, 0, 0), (167, 139, 250), np.exp(-((yy - 0.3 - 0.1 * np.cos(xx * 7)) ** 2) / 0.01)) * 0.6
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


def galaxy_tex(size=256):
    n = noise(size, size, 30, 5, 77)
    rgb = mix((20, 6, 40), (120, 60, 200), n ** 2) + mix((0, 0, 0), (255, 95, 200), np.clip(n - 0.6, 0, 1) * 2)
    rng = np.random.default_rng(1)
    stars = rng.random((size, size)) > 0.994
    rgb[stars] = 255
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))

# ── Sahne ortam (yansıma) haritaları: eşdikdörtgen 512×256 ──────────

def env_map(sky, glow, lights, kind, w=512, h=256, seed=5):
    yy, xx = np.mgrid[0:h, 0:w]
    v = yy / (h - 1)
    top, mid, low = [np.array(hex2rgb(c), np.float32) for c in sky]
    rgb = np.where(v[..., None] < 0.5, mix(top, mid, v * 2), mix(mid, low * 0.35, (v - 0.5) * 2))
    rnd = random.Random(seed)
    g = np.array(hex2rgb(glow), np.float32)
    horizon = np.exp(-((v - 0.5) ** 2) / 0.004)[..., None]
    rgb += g * horizon * 0.35
    for _ in range(18):
        cx, cy = rnd.uniform(0, w), rnd.uniform(h * 0.25, h * 0.55)
        col = np.array(hex2rgb(rnd.choice(lights)), np.float32)
        d2 = ((xx - cx) ** 2 + ((yy - cy) * 2) ** 2) / (rnd.uniform(20, 60) ** 2)
        rgb += col * np.exp(-d2)[..., None] * 0.55
    if kind == 'aurora':
        band = np.exp(-((v - 0.22 - 0.06 * np.sin(xx / w * 18)) ** 2) / 0.003)[..., None]
        rgb += np.array([92, 242, 176], np.float32) * band * 0.9
    if kind in ('golden_sunset',):
        sun = np.exp(-(((xx - w * 0.3) ** 2) + ((yy - h * 0.47) * 3) ** 2) / 900)[..., None]
        rgb += np.array([255, 210, 130], np.float32) * sun * 1.4
    stars = np.random.default_rng(seed).random((h, w)) > 0.997
    rgb[stars & (v < 0.45)] = 255
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


# ── Ek dokular ───────────────────────────────────────────────────────

def dilate_rgba(img: Image.Image, passes=6) -> Image.Image:
    """Şeffaf piksellere komşu rengini taşır: mip seviyelerinde koyu kenar (halo) oluşmaz."""
    a = np.asarray(img, np.float32) / 255
    rgb, al = a[..., :3].copy(), a[..., 3:4]
    mask = (al > 0.02).astype(np.float32)
    acc = rgb * mask
    w = mask.copy()
    for _ in range(passes):
        acc_b = np.asarray(Image.fromarray((np.clip(acc, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(2)), np.float32) / 255
        w_b = np.asarray(Image.fromarray((np.clip(w[..., 0], 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(2)), np.float32)[..., None] / 255
        fill = acc_b / np.maximum(w_b, 1e-4)
        hole = w < 0.5
        rgb = np.where(hole, np.where(w_b > 0.01, fill, rgb), rgb)
        acc = np.where(hole, rgb * (w_b > 0.01), acc)
        w = np.where(hole, (w_b > 0.01).astype(np.float32), w)
    out = np.concatenate([np.clip(rgb, 0, 1), al], -1)
    return Image.fromarray((out * 255).astype(np.uint8), 'RGBA')


def png_rgba_small(img: Image.Image) -> bytes:
    """Alfa kanallı dokuyu 256 renk paletine indirir (dosya boyutu ~3 kat küçülür)."""
    q = img.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    b = io.BytesIO(); q.save(b, 'PNG', optimize=True); return b.getvalue()


def core_needles(size=256, style='fir'):
    st = NEEDLE_STYLES[style]
    dark, light = np.array(hex2rgb(st['dark']), np.float32), np.array(hex2rgb(st['light']), np.float32)
    img = Image.new('RGB', (size, size), tuple(int(c * 0.55) for c in dark))
    d = ImageDraw.Draw(img); rnd = random.Random(4)
    for _ in range(2600):
        x, y = rnd.uniform(-8, size + 8), rnd.uniform(-8, size + 8)
        a = rnd.uniform(-0.6, 0.6) + (math.pi / 2 if rnd.random() < 0.5 else 0)
        L = rnd.uniform(5, 12)
        k = rnd.random() ** 1.6
        col = tuple(int(dark[c] * (0.6 + 0.4 * (1 - k)) * (1 - k) + light[c] * 0.7 * k) for c in range(3))
        for ox in (0, size, -size):
            for oy in (0, size, -size):
                d.line([(x + ox, y + oy), (x + ox + math.cos(a) * L, y + oy + math.sin(a) * L)], fill=col, width=2)
    return img


def owl_feathers(size=512, spots=0.6, seed=8):
    """Kar baykuşu tüyü: pul pul tüy deseni + koyu hilal benekler."""
    yy, xx = np.mgrid[0:size, 0:size] / size
    scale = (np.sin((xx * 22 + np.sin(yy * 40) * 0.25) * math.pi) * 0.5 + 0.5) * (np.sin(yy * 34 * math.pi) * 0.5 + 0.5)
    base = mix((214, 218, 226), (252, 252, 255), 0.55 + 0.45 * scale)
    img = Image.fromarray(base.astype(np.uint8))
    d = ImageDraw.Draw(img); rnd = random.Random(seed)
    count = int(140 * spots)
    for _ in range(count):
        x, y = rnd.uniform(0, size), rnd.uniform(size * 0.08, size * 0.92)
        w, h = rnd.uniform(7, 14), rnd.uniform(3, 6)
        col = (58 + rnd.randint(-10, 10), 52, 48)
        for ox in (0, size, -size):
            d.arc([x + ox - w, y - h, x + ox + w, y + h], 200, 340, fill=col, width=3)
    return img.filter(ImageFilter.GaussianBlur(0.8))


def flame(w=128, h=256):
    yy, xx = np.mgrid[0:h, 0:w]
    u = (xx / (w - 1)) * 2 - 1; v = 1 - yy / (h - 1)
    width = 0.75 * np.sqrt(np.clip(v, 0, 1)) * (1 - v) ** 0.6 + 0.02
    core = np.clip(1 - np.abs(u) / np.maximum(width, 1e-3), 0, 1)
    n = noise(w, h, 18, 3, 13)
    core = np.clip(core * (0.75 + 0.5 * n) - (v > 0.9) * 0.3, 0, 1)
    rgb = mix((255, 90, 20), (255, 230, 150), core ** 2)
    a = np.clip(core * 1.6, 0, 1) * np.clip(v * 6, 0, 1)
    out = np.dstack([rgb, a[..., None] * 255]).astype(np.uint8)
    return Image.fromarray(out, 'RGBA')


def mushroom_cap(size=256):
    img = Image.new('RGB', (size, size), (214, 40, 60)); d = ImageDraw.Draw(img); rnd = random.Random(2)
    n = noise(size, size, 30, 3, 6)
    img = Image.fromarray(mix((170, 22, 40), (230, 52, 70), n).astype(np.uint8)); d = ImageDraw.Draw(img)
    for row in range(5):
        y = size * (0.12 + row * 0.15)
        cnt = 4 + row
        for k in range(cnt):
            x = (k + (row % 2) * 0.5) / cnt * size + rnd.uniform(-6, 6)
            r = rnd.uniform(7, 12) * (1 - row * 0.1)
            for ox in (0, size, -size):
                d.ellipse([x + ox - r, y - r * 0.8, x + ox + r, y + r * 0.8], fill=(250, 246, 238))
    v = np.asarray(img, np.float32)
    v[int(size * 0.86):] = v[int(size * 0.86):] * 0.4 + np.array([240, 230, 220]) * 0.6
    return Image.fromarray(v.astype(np.uint8))


def birch_bark(w=256, h=512):
    n = noise(w, h, 30, 3, 15)
    img = Image.fromarray(mix((206, 202, 192), (246, 244, 238), n).astype(np.uint8)); d = ImageDraw.Draw(img); rnd = random.Random(7)
    for _ in range(90):
        y = rnd.uniform(0, h); x = rnd.uniform(0, w); L = rnd.uniform(10, 46); t = rnd.uniform(1.5, 4)
        for ox in (0, w, -w):
            d.ellipse([x + ox - L / 2, y - t, x + ox + L / 2, y + t], fill=(34, 30, 28))
    for _ in range(14):
        y = rnd.uniform(0, h)
        d.rectangle([0, y, w, y + rnd.uniform(1, 3)], fill=(120, 110, 100))
    return img


def gingerbread(size=256):
    n = noise(size, size, 20, 4, 19)
    rgb = mix((120, 64, 30), (176, 104, 52), n)
    rng = np.random.default_rng(3)
    speck = rng.random((size, size)) > 0.985
    rgb[speck] *= 0.6
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


def plaster(size=256, tint=(236, 226, 206), seed=23):
    n = noise(size, size, 16, 4, seed)
    return Image.fromarray(mix(np.array(tint) * 0.82, tint, n).astype(np.uint8))


def swirl(size=256, colors=((255, 255, 255), (224, 52, 72)), arms=6, twist=2.2):
    yy, xx = np.mgrid[0:size, 0:size] / (size - 1) * 2 - 1
    r = np.sqrt(xx ** 2 + yy ** 2); a = np.arctan2(yy, xx)
    band = (np.sin(a * arms + r * twist * math.pi * 2) > 0).astype(np.float32)
    band = np.asarray(Image.fromarray((band * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1)), np.float32) / 255
    if len(colors) == 2:
        rgb = mix(colors[0], colors[1], band)
    else:
        idx = ((a / (2 * math.pi) + 0.5) * len(colors) + r * twist).astype(int) % len(colors)
        rgb = np.array(colors, np.float32)[idx]
        rgb = np.asarray(Image.fromarray(rgb.astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2)), np.float32)
    rim = np.clip((r - 0.93) * 30, 0, 1)[..., None]
    rgb = rgb * (1 - rim) + np.array([250, 248, 244]) * rim
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


def window_glow(w=128, h=256, warm=(255, 196, 120), seed=1):
    yy, xx = np.mgrid[0:h, 0:w]
    v = yy / h; u = xx / w
    g = np.exp(-((u - 0.5) ** 2) / 0.12 - ((v - 0.55) ** 2) / 0.18)
    rgb = mix(np.array(warm) * 0.35, warm, g)
    rgb[(np.abs(u - 0.5) < 0.035) | (np.abs(v - 0.5) < 0.03)] = (40, 26, 18)
    rgb[(u < 0.06) | (u > 0.94) | (v < 0.05) | (v > 0.95)] = (40, 26, 18)
    rnd = random.Random(seed)
    if rnd.random() < 0.6:
        cx = rnd.uniform(0.25, 0.75)
        sil = ((u - cx) ** 2 / 0.01 + (v - 0.75) ** 2 / 0.04) < 1
        rgb[sil & (v > 0.55)] *= 0.55
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


def grass_blades(w=256, h=256, col=(90, 80, 52), seed=3):
    img = Image.new('RGBA', (w, h), (0, 0, 0, 0)); d = ImageDraw.Draw(img); rnd = random.Random(seed)
    for _ in range(26):
        x = rnd.uniform(10, w - 10); lean = rnd.uniform(-40, 40); top = rnd.uniform(h * 0.05, h * 0.5)
        k = rnd.uniform(0.6, 1.1)
        c = tuple(int(col[i] * k) for i in range(3)) + (255,)
        pts = [(x - 3, h), (x + 3, h), (x + lean * 0.6 + 1, (h + top) / 2), (x + lean, top), (x + lean * 0.6 - 1, (h + top) / 2)]
        d.polygon(pts, fill=c)
        if rnd.random() < 0.35:
            d.ellipse([x + lean - 4, top - 14, x + lean + 4, top + 6], fill=(120, 84, 50, 255))
    return dilate_rgba(img)


def ember_tex(size=256):
    n = noise(size, size, 14, 5, 61)
    cracks = np.clip(1 - np.abs(n - 0.5) * 9, 0, 1) ** 2
    rgb = mix((40, 8, 4), (255, 140, 40), cracks) + mix((0, 0, 0), (255, 220, 120), np.clip(cracks - 0.6, 0, 1) * 2)
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


def frost_tex(size=256, tint=(216, 236, 247)):
    n = noise(size, size, 6, 3, 71)
    rgb = mix(np.array(tint) * 0.85, (255, 255, 255), n)
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))


def stripes(size=256, a=(243, 236, 224), b=(29, 77, 53), width=0.18, count=8, diagonal=False):
    yy, xx = np.mgrid[0:size, 0:size] / size
    coord = (xx + yy) if diagonal else xx
    band = ((coord * count) % 1.0) < width
    rgb = np.where(band[..., None], np.array(b, np.float32), np.array(a, np.float32))
    return Image.fromarray(rgb.astype(np.uint8))


def roof_shingles(size=256, base=(92, 46, 38)):
    px = np.zeros((size, size, 3), np.float32); rows = 8; hgt = size // rows
    n = noise(size, size, 10, 3, 33)
    for r in range(rows):
        off = (r % 2) * 16
        for x in range(-32, size, 32):
            shade = 0.75 + 0.35 * ((x * 7 + r * 13) % 11) / 11
            px[r * hgt:(r + 1) * hgt, max(0, x + off):max(0, x + off + 30)] = np.array(base) * shade
        px[(r + 1) * hgt - 3:(r + 1) * hgt] *= 0.5
    px *= (0.85 + 0.3 * n[..., None])
    return Image.fromarray(np.clip(px, 0, 255).astype(np.uint8))


def mountain_tex(w=512, h=256):
    n = noise(w, h, 40, 5, 81)
    v = np.mgrid[0:h, 0:w][0] / h
    snowline = 0.45 + 0.15 * n
    rgb = np.where((v < snowline)[..., None], mix((210, 222, 236), (248, 250, 255), n), mix((40, 48, 62), (86, 96, 112), n))
    return Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
