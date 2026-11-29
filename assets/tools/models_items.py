"""Tepe süsleri, süsler, hediyeler, ışık ve sim zincirleri, ağaç etekleri ve Pırıl.

Kurallar: süslerin asma halkası orijindedir ve gövde −Y yönüne sarkar (çap ≈ 9–11 cm).
Tepe süsleri ve hediyeler y = 0'a oturur. Işık/sim zincirleri ortak ağaç siluetine göre üretilir."""
from __future__ import annotations

import math
import random

import numpy as np

from glb import (M, Material, Node, Part, RX, RY, RZ, S, T, box, cone, cylinder, disc, displace, extrude, flatten, heart_poly,
                 inflate, lathe, quat_from_matrix, ribbon, smooth_normals, sphere, spline, star_poly, superellipsoid, torus, tube,
                 twist_extrude)
import textures as tx
from models_tree import make_cone_geo, r_env

# ── Ortak malzemeler ─────────────────────────────────────────────────

def gold(name='gold', rough=0.22):
    return Material(name, (1.0, 0.84, 0.5, 1), metal=1.0, rough=rough)


def silver(name='silver', rough=0.16):
    return Material(name, (0.95, 0.96, 0.98, 1), metal=1.0, rough=rough)


def brass(name='brass', rough=0.34):
    return Material(name, (0.84, 0.62, 0.3, 1), metal=1.0, rough=rough)


def glossy(name, hexcol, metal=0.55, rough=0.07, **kw):
    r, g, b = tx.hex2rgb(hexcol)
    return Material(name, (r / 255, g / 255, b / 255, 1), metal=metal, rough=rough, **kw)


def srgb(hexcol, a=1.0):
    r, g, b = tx.hex2rgb(hexcol)
    return ((r / 255) ** 2.2, (g / 255) ** 2.2, (b / 255) ** 2.2, a)


def lin(hexcol, a=1.0):
    r, g, b = tx.hex2rgb(hexcol)
    return (r / 255, g / 255, b / 255, a)


def band(path, side_vec, width, thickness=0.0015):
    """Yan yönü sabitlenmiş şerit (fiyonk halkaları, kuyruklar)."""
    P = np.asarray(path, float)
    tang = np.gradient(P, axis=0)
    tang /= np.maximum(np.linalg.norm(tang, axis=1, keepdims=True), 1e-12)
    side_vec = np.asarray(side_vec, float)
    pos, nrm, uv, idx = [], [], [], []
    m = len(P)
    for i in range(m):
        s = side_vec - np.dot(side_vec, tang[i]) * tang[i]
        s /= max(np.linalg.norm(s), 1e-9)
        n = np.cross(s, tang[i])
        for sn in (1, -1):
            for ss in (-1, 1):
                pos.append(P[i] + s * width / 2 * ss + n * thickness / 2 * sn); nrm.append(n * sn); uv.append((i / (m - 1), 0.5 + 0.5 * ss))
    for i in range(m - 1):
        a, b = 4 * i, 4 * i + 4
        idx += [a, b, a + 1, a + 1, b, b + 1, a + 2, a + 3, b + 2, a + 3, b + 3, b + 2]
    return Part(pos, nrm, uv, idx)


def bow(size=0.1, width=0.03, tails=True):
    """Kurdele fiyonk: iki halka + düğüm + iki kuyruk. Orijin düğümün altı, +Y yukarı, halkalar ±X."""
    parts = []
    for side in (-1, 1):
        pts = []
        for k in range(29):
            t = k / 28 * 2 * math.pi
            x = side * size * (0.5 - 0.5 * math.cos(t)) * (1 + 0.1 * math.sin(t))
            y = size * 0.42 * math.sin(t) * (0.6 + 0.4 * (0.5 - 0.5 * math.cos(t))) + size * 0.25 * (0.5 - 0.5 * math.cos(t))
            pts.append((x, y + width * 0.4, 0))
        parts.append(band(pts, (0, 0, 1), width).xf(RY(side * 0.25)))
    if tails:
        for side in (-1, 1):
            pts = [(0, width * 0.3, 0), (side * size * 0.25, -size * 0.12, size * 0.06), (side * size * 0.45, -size * 0.38, size * 0.12), (side * size * 0.55, -size * 0.62, size * 0.1)]
            parts.append(band(spline(pts, 16), (0, 0, 1), width * 0.9))
    parts.append(superellipsoid(width * 0.65, width * 0.5, width * 0.62, 0.5, 14, 10).xf(T(0, width * 0.45, 0)))
    return Part.merge(parts)


def cap_and_loop(cap_r=0.0095, metal=None):
    metal = metal or gold('cap_gold', 0.3)
    prof = [(0.0, -0.022), (cap_r, -0.022), (cap_r * 1.05, -0.0205), (cap_r * 0.92, -0.019), (cap_r * 1.05, -0.0175), (cap_r * 0.92, -0.016),
            (cap_r * 1.04, -0.0145), (cap_r * 0.9, -0.013), (cap_r * 0.75, -0.0105), (0.0, -0.0098)]
    cap = lathe(prof, 20)
    loop = torus(0.0055, 0.0011, 18, 6).xf(M(T(0, -0.0055, 0), RX(math.pi / 2)))
    return [(cap, metal), (loop, Material('wire', (0.9, 0.82, 0.6, 1), metal=1.0, rough=0.3))]


def hanging(body_parts, cap_r=0.0095, metal=None):
    return body_parts + cap_and_loop(cap_r, metal)

# ── Süsler (25) ───────────────────────────────────────────────────────

R_BALL = 0.048
BALL_Y = -0.02 - R_BALL + 0.004


def bauble(mat, r=R_BALL, seg=30, rings=20):
    return sphere(r, seg, rings).xf(T(0, -0.02 - r + 0.004, 0))


def ornament_models():
    out = {}
    out['orn_bauble_ruby'] = hanging([(bauble(None), glossy('ruby_glass', '#b80f2b', 0.55, 0.06))])
    out['orn_bauble_sapphire'] = hanging([(bauble(None), glossy('sapphire_glass', '#1d4fc4', 0.85, 0.2))], metal=silver('cap_silver', 0.25))
    out['orn_bauble_emerald'] = hanging([(bauble(None), glossy('emerald_glass', '#0e6e45', 0.5, 0.06))])
    out['orn_bauble_gold'] = hanging([(bauble(None), Material('brushed_gold', (1.0, 0.74, 0.3, 1), metal=1.0, rough=0.36))])
    pearl = bauble(None)
    pearl.col = np.array([(1.0, 0.95 + 0.05 * math.sin(p[1] * 90), 0.92 + 0.08 * math.cos(p[0] * 80), 1) for p in pearl.pos], np.float32)
    out['orn_bauble_pearl'] = hanging([(pearl, Material('pearl', (0.97, 0.94, 0.89, 1), metal=0.18, rough=0.26))], metal=silver('cap_silver', 0.25))
    out['orn_bauble_frost'] = hanging([(bauble(None), Material('frost_glass', (0.9, 0.95, 1.0, 1), metal=0.0, rough=0.62, tex=tx.jpg(tx.frost_tex()), tex_mime='image/jpeg', emissive=(0.2, 0.28, 0.34)))], metal=silver('cap_silver', 0.25))

    # Altın damla: oluklu uzun damla
    prof = []
    for i in range(41):
        t = i / 40
        y = -0.02 - t * 0.13
        r = 0.032 * math.sin(math.pi * min(1, t * 1.35)) ** 0.8 * (1 - t) ** 0.35 + 0.002
        prof.append((r, y))
    tear = lathe(prof[::-1], 28)
    tear = displace(tear, lambda p: 0.0018 * math.cos(math.atan2(p[2], p[0]) * 12))
    out['orn_teardrop_gold'] = hanging([(tear, Material('tear_gold', (1.0, 0.72, 0.32, 1), metal=1.0, rough=0.24))], 0.008)

    icicle = twist_extrude(lambda: star_poly(6, 0.012, 0.0062, 0), 0.15, 36, 1.6, lambda t: (1 - t) ** 0.9 + 0.02)
    out['orn_icicle'] = hanging([(icicle.xf(T(0, -0.018, 0)), Material('icicle_glass', (0.86, 0.95, 1.0, 0.55), metal=0.0, rough=0.03, alpha='BLEND', emissive=(0.15, 0.22, 0.3), extras={'glass': True}))], 0.0085, silver('cap_silver', 0.25))

    out['orn_bell_brass'] = hanging(bell(brass('bell_brass', 0.3), ribbon_hex='#a3122b'), 0.008)

    out['orn_pinecone'] = hanging(pinecone(), 0.008, brass('cap_brass', 0.4))

    # Şeker baston: kıvrık ucu dala takılır; asma noktası kıvrımın tepesidir (orijin).
    hook = [(0.0, -0.018, 0.0)] + [(0.021 - 0.021 * math.cos(a), 0.021 * math.sin(a) - 0.012, 0) for a in np.linspace(0.1, math.pi, 14)]
    stem = [(0.042, -0.02 - 0.012 * k, 0) for k in range(1, 11)]
    path = np.array(hook + stem) - np.array([0.021, 0.0165, 0.0])
    cane = tube(path, 0.0075, 14)
    cane.uv[:, 1] *= 6
    candy_tex = tx.png(tx.stripes(128, (255, 255, 255), (224, 71, 94), 0.5, 4, diagonal=True))
    out['orn_candy_cane'] = [(cane, Material('candy', (1, 1, 1, 1), rough=0.18, metal=0.0, tex=candy_tex))]

    out['orn_snowflake_silver'] = flake_ornament(silver('flake_silver', 0.18), seed=3, size=0.05)
    star = extrude(star_poly(5, 0.035, 0.016), 0.012, bevel=0.004)
    out['orn_star_mini'] = hanging([(star.xf(T(0, -0.022 - 0.035, 0)), Material('star_gold', (1.0, 0.78, 0.38, 1), metal=1.0, rough=0.2, emissive=(0.35, 0.22, 0.05)))], 0.007)
    heart = inflate(heart_poly(64, 0.042), 0.016, 10)
    out['orn_heart_red'] = hanging([(heart.xf(T(0, -0.05, 0)), Material('velvet_red', (0.74, 0.06, 0.13, 1), metal=0.0, rough=0.84, tex=tx.jpg(tx.paper('velvet', 128)), tex_mime='image/jpeg', extras={'sheen': 0.6}))], 0.007)

    out['orn_bauble_aurora'] = hanging([(bauble(None), Material('aurora_glass', (0.6, 0.95, 0.9, 1), metal=0.35, rough=0.08, tex=tx.jpg(tx.aurora_tex()), tex_mime='image/jpeg', emissive=(1, 1, 1), emissive_tex=tx.png(tx.aurora_tex(128)), emissive_strength=1.2))], metal=silver('cap_silver', 0.25))
    crystal_bell = flatten(lathe(bell_profile()[::-1], 10))
    out['orn_bell_crystal'] = hanging([(crystal_bell.xf(T(0, -0.02, 0)), Material('crystal_clear', (0.88, 0.96, 1.0, 0.5), metal=0.0, rough=0.02, alpha='BLEND', emissive=(0.1, 0.18, 0.25), extras={'glass': True})),
                                        (sphere(0.008, 12, 8).xf(T(0, -0.068, 0)), silver('clapper', 0.2))], 0.008, silver('cap_silver', 0.2))
    out['orn_lantern_brass'] = lantern(0.9)
    out['orn_mushroom_glass'] = mushroom()
    out['orn_bauble_galaxy'] = hanging([(bauble(None), Material('galaxy_glass', (0.5, 0.35, 0.9, 1), metal=0.3, rough=0.05, tex=tx.jpg(tx.galaxy_tex()), tex_mime='image/jpeg', emissive=(1, 1, 1), emissive_tex=tx.png(tx.galaxy_tex(128)), emissive_strength=1.4))])
    out['orn_finial_royal'] = royal_finial()
    out['orn_snowglobe'] = snowglobe()
    out['orn_bauble_ember'] = hanging([(bauble(None), Material('ember_glass', (0.3, 0.08, 0.04, 1), metal=0.2, rough=0.12, tex=tx.jpg(tx.ember_tex()), tex_mime='image/jpeg', emissive=(1, 1, 1), emissive_tex=tx.png(tx.ember_tex(128)), emissive_strength=2.4, extras={'flicker': 0.25}))], metal=brass('cap_brass', 0.4))
    out['orn_snowflake_crystal'] = flake_ornament(Material('flake_crystal', (0.85, 0.95, 1.0, 0.6), metal=0.0, rough=0.03, alpha='BLEND', emissive=(0.3, 0.55, 0.75), emissive_strength=1.2, extras={'glass': True}), seed=9, size=0.056, faceted=True)
    out['orn_bauble_ice'] = hanging([(bauble(None), Material('ice_glass', (0.78, 0.92, 1.0, 0.78), metal=0.05, rough=0.05, alpha='BLEND', tex=tx.jpg(tx.ice(256)), tex_mime='image/jpeg', emissive=(0.12, 0.25, 0.35), extras={'glass': True}))], metal=silver('cap_silver', 0.2))
    out['orn_bell_silver'] = hanging(bell(silver('bell_silver', 0.14), ribbon_hex='#9fb3cc'), 0.008, silver('cap_silver', 0.2))
    return out


def bell_profile():
    return [(0.0, -0.002), (0.006, -0.002), (0.011, -0.008), (0.014, -0.016), (0.0155, -0.026), (0.017, -0.036), (0.021, -0.044), (0.03, -0.05), (0.033, -0.053), (0.031, -0.055), (0.022, -0.052), (0.0, -0.05)]


def bell(mat, ribbon_hex='#a3122b'):
    shell = lathe(bell_profile()[::-1], 30)
    lip = torus(0.032, 0.0022, 30, 6).xf(T(0, -0.0535, 0))
    clapper = sphere(0.007, 14, 10).xf(T(0, -0.055, 0))
    rib = glossy('bell_ribbon', ribbon_hex, 0.1, 0.45)
    b = bow(0.022, 0.009, tails=True).xf(M(T(0, -0.012, 0.012), RX(-0.35), S(0.9)))
    return [(shell.xf(T(0, -0.02, 0)), mat), (lip.xf(T(0, -0.02, 0)), mat), (clapper.xf(T(0, -0.02, 0)), mat), (b, rib)]


def pinecone():
    geo = make_cone_geo().xf(T(0, -0.022, 0))
    pos = geo.pos
    snowy = np.clip((pos[:, 1] + 0.06) * 30, 0, 1) * (geo.nrm[:, 1] > 0.35)
    col = np.ones((len(pos), 4), np.float32)
    base = np.array([0.42, 0.27, 0.15])
    for i in range(len(pos)):
        col[i, :3] = base + (np.array([0.97, 0.98, 1.0]) - base) * snowy[i] * 0.95
    geo.col = col
    return [(geo, Material('cone_scales', (1, 1, 1, 1), rough=0.85))]


def flake_polys(seed, size):
    """Altı kollu kar tanesi: her kol (gövde + yan dallar) ayrı dışbükey parçalardan oluşur."""
    rnd = random.Random(seed)
    polys = []
    w = size * 0.06
    for k in range(6):
        a = k * math.pi / 3
        ca, sa = math.cos(a), math.sin(a)

        def rot(p):
            return (p[0] * ca - p[1] * sa, p[0] * sa + p[1] * ca)
        polys.append([rot(p) for p in [(0, -w), (size, -w * 0.6), (size * 1.06, 0), (size, w * 0.6), (0, w)]])
        branches = [(0.35, 0.32), (0.6, 0.26), (0.82, 0.15)] if seed % 2 else [(0.3, 0.22), (0.5, 0.34), (0.72, 0.22)]
        for t, L in branches:
            for side in (1, -1):
                bx = size * t; L = size * L
                ang = side * math.radians(55)
                tipx, tipy = bx + math.cos(ang) * L, math.sin(ang) * L
                pw = w * 0.55
                nx, ny = -math.sin(ang) * pw, math.cos(ang) * pw
                polys.append([rot(p) for p in [(bx - pw, 0), (tipx - nx, tipy - ny), (tipx + math.cos(ang) * pw, tipy + math.sin(ang) * pw), (tipx + nx, tipy + ny), (bx + pw, 0)]])
    hexr = size * 0.16
    polys.append([(math.cos(a) * hexr, math.sin(a) * hexr) for a in np.linspace(0, 2 * math.pi, 7)[:-1]])
    return polys


def flake_ornament(mat, seed=3, size=0.05, faceted=False):
    parts = []
    for poly in flake_polys(seed, size):
        e = extrude(poly, 0.004, bevel=0.0012)
        parts.append(flatten(e) if faceted else e)
    flake = Part.merge(parts).xf(M(T(0, -0.012 - size * 1.06, 0), RZ(math.pi / 2)))
    loop = torus(0.0055, 0.0011, 18, 6).xf(M(T(0, -0.0055, 0), RX(math.pi / 2)))
    return [(flake, mat), (loop, Material('wire', (0.9, 0.9, 0.95, 1), metal=1.0, rough=0.25))]


def lantern(scale=1.0, light=True):
    s = scale
    frame = brass('lantern_brass', 0.38)
    parts = []
    hw, h = 0.022 * s, 0.05 * s
    y0 = -0.0415 * s
    for dx in (-1, 1):
        for dz in (-1, 1):
            parts.append(box(0.004 * s, h, 0.004 * s).xf(T(dx * hw, y0 - h / 2, dz * hw)))
    parts.append(box(hw * 2 + 0.01 * s, 0.006 * s, hw * 2 + 0.01 * s).xf(T(0, y0 - h - 0.003 * s, 0)))
    parts.append(box(hw * 2 + 0.008 * s, 0.005 * s, hw * 2 + 0.008 * s).xf(T(0, y0 + 0.0025 * s, 0)))
    roof = cone(hw * 1.75, 0.022 * s, 4).xf(M(T(0, y0 + 0.004 * s, 0), RY(math.pi / 4)))
    parts.append(flatten(roof))
    parts.append(torus(0.007 * s, 0.0015 * s, 16, 6).xf(M(T(0, y0 + 0.033 * s, 0), RX(math.pi / 2))))
    glass = []
    for k in range(4):
        glass.append(box(hw * 2, h, 0.0008).xf(M(RY(k * math.pi / 2), T(0, y0 - h / 2, hw))))
    candle = cylinder(0.0065 * s, 0.02 * s, 14).xf(T(0, y0 - h, 0))
    flame = lathe([(0.0, 0.0), (0.0035 * s, 0.004 * s), (0.003 * s, 0.009 * s), (0.0, 0.016 * s)], 12).xf(T(0, y0 - h + 0.022 * s, 0))
    out = [(Part.merge(parts), frame), (Part.merge(glass), Material('lantern_glass', (0.95, 0.9, 0.8, 0.25), metal=0.0, rough=0.05, alpha='BLEND', extras={'glass': True})),
           (candle, Material('candle_wax', (0.96, 0.92, 0.82, 1), rough=0.6, emissive=(0.25, 0.16, 0.06))),
           (flame, Material('flame', (1.0, 0.8, 0.45, 1), rough=1.0, emissive=(1.0, 0.62, 0.22), emissive_strength=6.0, extras={'flicker': 0.6}))]
    return out


def mushroom():
    cap = lathe([(0.0, -0.016), (0.012, -0.017), (0.026, -0.024), (0.034, -0.034), (0.035, -0.04), (0.03, -0.043), (0.012, -0.041), (0.0, -0.04)][::-1], 36)
    stem = lathe([(0.0, -0.075), (0.012, -0.075), (0.014, -0.07), (0.011, -0.058), (0.01, -0.045), (0.0, -0.04)], 24)
    cap_tex = tx.jpg(tx.mushroom_cap())
    loop = torus(0.0055, 0.0011, 18, 6).xf(M(T(0, -0.0055, 0), RX(math.pi / 2)))
    clip = cylinder(0.004, 0.008, 12).xf(T(0, -0.017, 0))
    return [(cap, Material('mushroom_cap', (1, 1, 1, 1), metal=0.35, rough=0.08, tex=cap_tex, tex_mime='image/jpeg')),
            (stem, glossy('mushroom_stem', '#f4efe6', 0.15, 0.14)), (clip, gold('clip_gold', 0.3)),
            (loop, Material('wire', (0.9, 0.82, 0.6, 1), metal=1.0, rough=0.3))]


def royal_finial():
    prof = [(0.0, -0.012), (0.008, -0.013), (0.011, -0.02), (0.016, -0.03), (0.024, -0.042), (0.028, -0.05), (0.024, -0.058), (0.012, -0.066),
            (0.009, -0.072), (0.014, -0.08), (0.02, -0.092), (0.022, -0.1), (0.018, -0.11), (0.009, -0.12), (0.006, -0.135), (0.003, -0.16), (0.0, -0.18)]
    body = lathe(prof[::-1], 40)
    col = []
    for p in body.pos:
        y = p[1]
        burgundy = (-0.06 > y > -0.075) or (-0.1 > y > -0.112) or y < -0.14
        col.append((0.48, 0.12, 0.23, 1) if burgundy else (1, 1, 1, 1))
    body.col = np.array(col, np.float32)
    beads = [sphere(0.0025, 8, 6).xf(T(math.cos(a) * 0.0285, -0.05, math.sin(a) * 0.0285)) for a in np.linspace(0, 2 * math.pi, 25)[:-1]]
    return hanging([(body, Material('royal', (1.0, 0.76, 0.36, 1), metal=0.9, rough=0.2)), (Part.merge(beads), Material('royal_pearls', (0.96, 0.93, 0.88, 1), metal=0.2, rough=0.25))], 0.009)


def snowglobe():
    globe = sphere(0.038, 36, 24).xf(T(0, -0.075, 0))
    base = lathe([(0.0, -0.125), (0.034, -0.125), (0.036, -0.12), (0.03, -0.112), (0.028, -0.104), (0.031, -0.1), (0.0, -0.1)], 36)
    ground = disc(0.033, 28).xf(T(0, -0.098, 0))
    house = box(0.022, 0.016, 0.018).xf(T(0, -0.09, -0.004))
    roof = flatten(cone(0.019, 0.014, 4).xf(M(T(0, -0.082, -0.004), RY(math.pi / 4), S(1.0, 1.0, 0.8))))
    window = box(0.006, 0.006, 0.001).xf(T(0.004, -0.09, 0.0055))
    trees = [cone(0.007, 0.02, 10).xf(T(x, -0.098, z)) for x, z in ((-0.018, 0.008), (0.017, 0.01), (0.012, -0.018))]
    flakes = [sphere(0.0012, 6, 4).xf(T(*(np.random.default_rng(k).uniform(-0.025, 0.025, 3) + np.array([0, -0.07, 0])))) for k in range(18)]
    out = [(base, Material('globe_base', (1.0, 0.76, 0.36, 1), metal=1.0, rough=0.25)), (ground, Material('globe_snow', (0.97, 0.98, 1.0, 1), rough=0.8)),
           (house, glossy('globe_house', '#b33a3a', 0.0, 0.6)), (roof, Material('globe_roof', (0.96, 0.97, 1.0, 1), rough=0.7)),
           (window, Material('globe_window', (1.0, 0.8, 0.4, 1), emissive=(1.0, 0.7, 0.3), emissive_strength=3.0)),
           (Part.merge(trees), glossy('globe_trees', '#1d4d35', 0.0, 0.7)), (Part.merge(flakes), Material('globe_flakes', (1, 1, 1, 1), rough=0.5, emissive=(0.5, 0.5, 0.5))),
           (globe, Material('globe_glass', (0.92, 0.97, 1.0, 0.22), metal=0.0, rough=0.02, alpha='BLEND', extras={'glass': True}))]
    return hanging(out, 0.008)

# ── Tepe süsleri (9) ─────────────────────────────────────────────────

def sleeve(mat, h=0.1, r=0.028):
    return (lathe([(r, 0.0), (r * 0.95, h * 0.3), (r * 0.7, h * 0.7), (r * 0.45, h), (0.0, h + 0.01)], 24), mat)


def topper_models():
    out = {}
    g = Material('topper_gold', (1.0, 0.78, 0.36, 1), metal=1.0, rough=0.16, emissive=(0.4, 0.27, 0.08), emissive_strength=1.4)
    star = extrude(star_poly(5, 0.13, 0.055), 0.028, bevel=0.012)
    out['topper_star_classic'] = [(star.xf(T(0, 0.2, 0)), g), sleeve(gold('sleeve_gold', 0.3)), (sphere(0.02, 18, 12).xf(T(0, 0.2, 0.024)), g)]

    north = extrude(star_poly(8, 0.14, 0.035), 0.022, bevel=0.009)
    inner = extrude(star_poly(4, 0.075, 0.022, math.pi / 4), 0.03, bevel=0.01)
    ice = Material('north_ice', (0.88, 0.95, 1.0, 1), metal=0.6, rough=0.08, emissive=(0.55, 0.78, 1.0), emissive_strength=1.6)
    out['topper_star_north'] = [(north.xf(T(0, 0.21, 0)), ice), (inner.xf(T(0, 0.21, 0.006)), Material('north_core', (1, 1, 1, 1), metal=0.2, rough=0.05, emissive=(0.9, 0.95, 1.0), emissive_strength=3.0)), sleeve(silver('sleeve_silver', 0.25))]

    parts = [extrude(p, 0.008, bevel=0.0025) for p in flake_polys(5, 0.12)]
    flake = Part.merge(parts).xf(M(T(0, 0.2, 0), RZ(math.pi / 2)))
    out['topper_snowflake'] = [(flake, Material('flake_top', (0.92, 0.95, 1.0, 1), metal=1.0, rough=0.14, emissive=(0.25, 0.32, 0.45))), sleeve(silver('sleeve_silver', 0.25))]

    velvet = Material('bow_velvet', (0.6, 0.05, 0.12, 1), metal=0.0, rough=0.82, tex=tx.jpg(tx.paper('velvet', 128)), tex_mime='image/jpeg', extras={'sheen': 0.7})
    b = bow(0.15, 0.055).xf(T(0, 0.12, 0.02))
    edge = []
    for side in (-1, 1):
        pts = []
        for k in range(29):
            t = k / 28 * 2 * math.pi
            x = side * 0.15 * (0.5 - 0.5 * math.cos(t)) * (1 + 0.1 * math.sin(t))
            y = 0.15 * 0.42 * math.sin(t) * (0.6 + 0.4 * (0.5 - 0.5 * math.cos(t))) + 0.15 * 0.25 * (0.5 - 0.5 * math.cos(t)) + 0.055 * 0.4
            pts.append((x, y, 0.0285))
        edge.append(tube(pts, 0.0022, 6, caps=False).xf(M(T(0, 0.12, 0.02), RY(side * 0.25))))
    out['topper_bow_velvet'] = [(b, velvet), (Part.merge(edge), gold('bow_trim', 0.25)), sleeve(Material('sleeve_dark', (0.25, 0.03, 0.06, 1), rough=0.6))]

    finial_prof = [(0.03, 0.0), (0.03, 0.03), (0.022, 0.05), (0.03, 0.065), (0.052, 0.1), (0.058, 0.125), (0.05, 0.15), (0.026, 0.17), (0.016, 0.19),
                   (0.028, 0.21), (0.034, 0.23), (0.026, 0.25), (0.012, 0.27), (0.008, 0.3), (0.004, 0.34), (0.0, 0.38)]
    finial = lathe(finial_prof, 40)
    stripe = tx.stripes(256, (210, 236, 250), (255, 255, 255), 0.12, 10)
    out['topper_finial_glass'] = [(finial, Material('mercury_glass', (0.75, 0.9, 1.0, 1), metal=0.92, rough=0.06, tex=tx.jpg(stripe), tex_mime='image/jpeg'))]

    halo_main = torus(0.12, 0.007, 64, 10).xf(M(T(0, 0.26, 0), RX(math.pi / 2 - 0.25)))
    halo_in = torus(0.095, 0.0035, 64, 8).xf(M(T(0, 0.26, 0), RX(math.pi / 2 - 0.25)))
    sparks = [sphere(0.008, 10, 8).xf(M(T(0, 0.26, 0), RX(math.pi / 2 - 0.25), T(math.cos(a) * 0.12, 0, math.sin(a) * 0.12))) for a in np.linspace(0, 2 * math.pi, 9)[:-1]]
    stem = tube([(0, 0.08, 0), (0, 0.13, 0), (0, 0.15, 0)], 0.003, 8)
    glow = Material('halo_light', (1.0, 0.95, 0.82, 1), metal=0.0, rough=0.3, emissive=(1.0, 0.86, 0.55), emissive_strength=5.0)
    out['topper_halo'] = [(Part.merge([halo_main, halo_in]), glow), (Part.merge(sparks), Material('halo_sparks', (1, 1, 1, 1), emissive=(1.0, 0.95, 0.85), emissive_strength=8.0, extras={'twinkle': 1})),
                          (stem, gold('halo_stem', 0.3)), sleeve(gold('sleeve_gold', 0.3), 0.09)]

    out['topper_crown_gold'] = crown(1.0)

    head = Part.merge([extrude(star_poly(4, 0.06, 0.018, 0), 0.016, bevel=0.006), sphere(0.024, 20, 14)]).xf(T(0.05, 0.27, 0))
    tail_path = [(0.05 + 0.0, 0.27, 0), (-0.02, 0.27, -0.02), (-0.1, 0.24, -0.05), (-0.18, 0.18, -0.06), (-0.22, 0.1, -0.05)]
    tail = tube(spline(tail_path, 40), 0.02, 14, caps=False, radius_fn=lambda t: 0.022 * (1 - t) ** 1.2 + 0.001)
    tail.col = np.array([(1, 1, 1, max(0.0, 1 - i / len(tail.pos)) * 0.85) for i in range(len(tail.pos))], np.float32)
    out['topper_comet'] = [(head, Material('comet_head', (1.0, 0.95, 0.82, 1), metal=0.4, rough=0.1, emissive=(1.0, 0.9, 0.62), emissive_strength=5.0)),
                           (tail, Material('comet_tail', (0.75, 0.95, 1.0, 0.7), metal=0.0, rough=0.4, alpha='BLEND', emissive=(0.4, 0.8, 1.0), emissive_strength=3.0, extras={'additive': True})),
                           sleeve(silver('sleeve_silver', 0.25), 0.09), (tube([(0, 0.08, 0), (0.02, 0.17, 0), (0.05, 0.25, 0)], 0.0028, 8), silver('comet_wire', 0.3))]

    frost_star = extrude(star_poly(5, 0.13, 0.058), 0.03, bevel=0.012)
    rng = np.random.default_rng(7)
    spikes = []
    for _ in range(60):
        a = rng.uniform(0, 2 * math.pi); rr = rng.uniform(0.01, 0.1)
        x, y = math.cos(a) * rr, math.sin(a) * rr
        h = rng.uniform(0.006, 0.016)
        spikes.append(flatten(cone(0.0035, h, 5)).xf(M(T(x, 0.2 + y, 0.026), RX(math.pi / 2 + rng.uniform(-0.6, 0.6)), RZ(rng.uniform(-0.6, 0.6)))))
    out['topper_star_frost'] = [(frost_star.xf(T(0, 0.2, 0)), Material('frost_star', (0.93, 0.97, 1.0, 1), metal=0.25, rough=0.38, tex=tx.jpg(tx.frost_tex(256, (220, 240, 255))), tex_mime='image/jpeg', emissive=(0.35, 0.6, 0.85), emissive_strength=1.4)),
                                (Part.merge(spikes), Material('frost_spikes', (0.9, 0.97, 1.0, 0.85), metal=0.0, rough=0.05, alpha='BLEND', emissive=(0.5, 0.8, 1.0), extras={'glass': True})), sleeve(silver('sleeve_silver', 0.25))]
    return out


def crown(scale=1.0):
    s = scale
    band_prof = [(0.07 * s, 0.07 * s), (0.074 * s, 0.075 * s), (0.072 * s, 0.085 * s), (0.068 * s, 0.13 * s), (0.071 * s, 0.135 * s), (0.068 * s, 0.14 * s)]
    band_outer = lathe(band_prof, 48)
    band_inner = lathe([(p[0] - 0.004 * s, p[1]) for p in band_prof][::-1], 48)
    points = []
    gems = []
    for k in range(8):
        a = k * math.pi / 4
        tri = extrude([(-0.018 * s, 0), (0.018 * s, 0), (0.0, 0.07 * s)], 0.006 * s, bevel=0.0015 * s)
        points.append(tri.xf(M(RY(-a + math.pi / 2), T(0, 0.135 * s, 0.069 * s))))
        points.append(sphere(0.008 * s, 12, 8).xf(M(RY(-a + math.pi / 2), T(0, 0.135 * s + 0.072 * s, 0.069 * s))))
        gems.append((sphere(0.009 * s, 10, 8).xf(M(RY(-a + math.pi / 2), T(0, 0.105 * s, 0.075 * s), S(1, 1, 0.5))), k % 2))
    goldm = Material('crown_gold', (1.0, 0.76, 0.33, 1), metal=1.0, rough=0.2, emissive=(0.25, 0.16, 0.04))
    ruby = Material('gem_ruby', (0.85, 0.1, 0.2, 1), metal=0.1, rough=0.02, emissive=(0.5, 0.04, 0.1), emissive_strength=1.5)
    aqua = Material('gem_aqua', (0.3, 0.85, 1.0, 1), metal=0.1, rough=0.02, emissive=(0.1, 0.45, 0.6), emissive_strength=1.5)
    cushion = superellipsoid(0.066 * s, 0.04 * s, 0.066 * s, 0.8, 24, 12).xf(T(0, 0.11 * s, 0))
    out = [(Part.merge([band_outer, band_inner, *points]), goldm),
           (Part.merge([flatten(g) for g, k in gems if k == 0]), ruby), (Part.merge([flatten(g) for g, k in gems if k == 1]), aqua),
           (cushion, Material('crown_velvet', (0.45, 0.04, 0.12, 1), rough=0.85, extras={'sheen': 0.7}))]
    if scale == 1.0:
        out.append(sleeve(gold('sleeve_gold', 0.3), 0.08))
    return out

# ── Hediyeler (6) ────────────────────────────────────────────────────

def gift_box(w, h, d, paper_img, ribbon_mat, lid_h=0.05, bow_size=0.09, uv=3.0, name='paper', paper_mat=None):
    paper = paper_mat or Material(name, (1, 1, 1, 1), rough=0.55, metal=0.0, tex=tx.jpg(paper_img), tex_mime='image/jpeg')
    base = box(w, h - lid_h * 0.7, d, uv).xf(T(0, (h - lid_h * 0.7) / 2, 0))
    lid = box(w + 0.012, lid_h, d + 0.012, uv).xf(T(0, h - lid_h / 2, 0))
    rw = min(w, d) * 0.16
    bands = [
        box(w + 0.003, h - lid_h * 0.7, rw, 1).xf(T(0, (h - lid_h * 0.7) / 2, 0)),
        box(rw, h - lid_h * 0.7, d + 0.003, 1).xf(T(0, (h - lid_h * 0.7) / 2, 0)),
        box(w + 0.015, lid_h + 0.003, rw, 1).xf(T(0, h - lid_h / 2, 0)),
        box(rw, lid_h + 0.003, d + 0.015, 1).xf(T(0, h - lid_h / 2, 0)),
    ]
    b = bow(bow_size, rw * 1.05).xf(T(0, h + 0.0015, 0))
    return [(Part.merge([base, lid]), paper), (Part.merge(bands + [b]), ribbon_mat)]


def gift_models():
    out = {}
    satin_gold = Material('satin_gold', (1.0, 0.8, 0.42, 1), metal=0.65, rough=0.28)
    out['gift_box_ruby'] = gift_box(0.34, 0.26, 0.3, tx.paper('ruby_dots'), satin_gold, name='paper_ruby')
    out['gift_box_gold'] = gift_box(0.3, 0.3, 0.3, tx.paper('gold_stripes'), Material('satin_cream', (0.95, 0.92, 0.86, 1), metal=0.15, rough=0.35), name='paper_gold')
    out['gift_box_tall'] = gift_box(0.2, 0.46, 0.2, tx.stripes(256, (243, 236, 224), (29, 77, 53), 0.15, 9), Material('velvet_green', (0.08, 0.3, 0.2, 1), rough=0.8, extras={'sheen': 0.5}), lid_h=0.06, bow_size=0.075, name='paper_tall')
    # Şapka kutusu
    navy = Material('paper_navy', (1, 1, 1, 1), rough=0.6, tex=tx.jpg(tx.paper('navy_stars')), tex_mime='image/jpeg')
    body = cylinder(0.17, 0.2, 48, caps=True)
    body.uv[:, 0] *= 3
    lid = cylinder(0.178, 0.055, 48).xf(T(0, 0.19, 0))
    ribbon_ring = lathe([(0.1795, 0.2), (0.1795, 0.235)], 48)
    goldsat = Material('satin_gold', (1.0, 0.8, 0.42, 1), metal=0.65, rough=0.28)
    b = bow(0.085, 0.03).xf(T(0, 0.246, 0))
    out['gift_hatbox'] = [(Part.merge([body, lid]), navy), (Part.merge([ribbon_ring, b]), goldsat)]
    # Yığın
    stack = []
    specs = [((0.32, 0.18, 0.28), tx.paper('candy'), lin('#e0475e'), 0.0, 0.0), ((0.24, 0.15, 0.22), tx.stripes(256, (85, 231, 255), (255, 255, 255), 0.2, 8), lin('#1f4fbf'), 0.18, 0.4),
             ((0.16, 0.12, 0.16), tx.paper('gold_stripes'), lin('#a3122b'), 0.33, -0.3)]
    for i, ((w, h, d), img, rib, y, rot) in enumerate(specs):
        parts = gift_box(w, h, d, img, Material(f'stack_ribbon_{i}', rib, metal=0.3, rough=0.35), lid_h=0.035, bow_size=0.05 + 0.01 * (i == 2), name=f'stack_paper_{i}')
        if i < 2:
            parts = [parts[0], (Part.merge([p for p in [parts[1][0]]]), parts[1][1])]
        for part, mat in parts:
            stack.append((part.xf(M(T(0.02 * i, y, -0.01 * i), RY(rot))), mat))
    out['gift_stack'] = stack
    # Kadife kutu: altın köşe kenarları ve mühür
    vel = Material('box_velvet', (0.36, 0.025, 0.09, 1), rough=0.88, tex=tx.jpg(tx.paper('velvet', 256)), tex_mime='image/jpeg', extras={'sheen': 0.8})
    parts = gift_box(0.3, 0.24, 0.3, tx.paper('velvet'), Material('satin_gold_v', (1.0, 0.8, 0.42, 1), metal=0.7, rough=0.25), lid_h=0.06, bow_size=0.085, paper_mat=vel)
    trims = []
    for x in (-0.156, 0.156):
        for z in (-0.156, 0.156):
            trims.append(box(0.008, 0.062, 0.008).xf(T(x, 0.24 - 0.03, z)))
    for z in (-0.156, 0.156):
        trims.append(box(0.32, 0.008, 0.008).xf(T(0, 0.24 - 0.058, z)))
    for x in (-0.156, 0.156):
        trims.append(box(0.008, 0.008, 0.32).xf(T(x, 0.24 - 0.058, 0)))
    seal = lathe([(0.0, 0.0), (0.03, 0.0), (0.032, 0.004), (0.028, 0.007), (0.0, 0.007)], 28).xf(M(T(0.07, 0.10, 0.151), RX(math.pi / 2)))
    sealstar = extrude(star_poly(5, 0.016, 0.007), 0.004, bevel=0.001).xf(T(0.07, 0.10, 0.159))
    out['gift_box_velvet'] = parts + [(Part.merge(trims), gold('velvet_trim', 0.2)), (Part.merge([seal, sealstar]), Material('wax_gold', (1.0, 0.74, 0.32, 1), metal=0.9, rough=0.3))]
    return out

# ── Etekler, ışıklar, simler ─────────────────────────────────────────

def skirt(trim=False):
    seg, rings = 96, 14
    pos, uv = [], []
    for i in range(rings + 1):
        r = 0.16 + (0.98 - 0.16) * i / rings
        for j in range(seg + 1):
            a = 2 * math.pi * j / seg
            fold = math.sin(a * 9 + math.sin(a * 3) * 0.6) * (r - 0.16) * 0.07 + math.sin(a * 17) * (r - 0.16) * 0.015
            y = 0.035 + fold + 0.05 * (1 - (r - 0.16) / 0.82) ** 2
            pos.append((r * math.cos(a), y, r * math.sin(a))); uv.append((j / seg * 8, i / rings * 2))
    idx = []
    w = seg + 1
    for i in range(rings):
        for j in range(seg):
            a, b, c, d = i * w + j, i * w + j + 1, (i + 1) * w + j, (i + 1) * w + j + 1
            idx += [a, b, c, b, d, c]
    pos = np.array(pos)
    top = Part(pos, smooth_normals(pos, idx), uv, idx)
    rim_pts = [p for p in pos[rings * w: rings * w + w]]
    rim = tube(rim_pts, 0.018 if trim else 0.026, 10, caps=False)
    return top, rim


def extras_models():
    out = {}
    top, rim = skirt()
    knit = Material('knit', (1, 1, 1, 1), rough=0.92, tex=tx.jpg(tx.knit(256)), tex_mime='image/jpeg', double=True, extras={'sheen': 0.4})
    rng = np.random.default_rng(5)
    poms = []
    rim_pts = top.pos[-97:]
    for k in range(0, 96, 6):
        p = rim_pts[k]
        poms.append(displace(sphere(0.024, 12, 8), lambda q: 0.004 * math.sin(q[0] * 400) * math.cos(q[2] * 380)).xf(T(p[0], p[1] - 0.01, p[2])))
    out['skirt_knit'] = [(top, knit), (rim, Material('knit_rim', (0.9, 0.88, 0.84, 1), rough=0.95, tex=tx.jpg(tx.knit(128, (232, 225, 212), (232, 225, 212))), tex_mime='image/jpeg')),
                         (Part.merge(poms), Material('pompom', (0.64, 0.07, 0.17, 1), rough=1.0))]
    top2, rim2 = skirt(trim=True)
    out['skirt_velvet'] = [(top2, Material('skirt_velvet', (0.4, 0.025, 0.08, 1), rough=0.85, tex=tx.jpg(tx.paper('velvet', 256)), tex_mime='image/jpeg', double=True, extras={'sheen': 0.8})), (rim2, gold('skirt_trim', 0.22))]
    out['lights_warm'] = light_string(['#ffd9a0', '#ffcf8a', '#ffe2b8'], bulb='mini', turns=7.5, spacing=0.085, twinkle=1)
    out['lights_multicolor'] = light_string(['#e0475e', '#55e7ff', '#f6c661', '#5cf2b0', '#ff8a3d'], bulb='c9', turns=6.0, spacing=0.14, twinkle=1)
    out['lights_aurora'] = light_string(['#5cf2b0', '#55e7ff', '#a78bfa'], bulb='fairy', turns=9.0, spacing=0.06, twinkle=2)
    out['garland_gold'] = garland('tinsel')
    out['garland_pearl'] = garland('pearl')
    return out


def spiral(turns, offset=0.035, y0=0.38, y1=2.2, samples=900, swag=0.0, swag_count=0, phase=0.0):
    pts = []
    for i in range(samples + 1):
        t = i / samples
        y = y0 + (y1 - y0) * t
        a = phase + turns * 2 * math.pi * t
        if swag:
            # her sarımda swag_count sarkma: kemerli asılış
            local = (a * swag_count / (2 * math.pi)) % 1
            y -= swag * math.sin(math.pi * local) * (1 - t * 0.5)
        r = r_env(y) + offset
        pts.append((math.cos(a) * r, y, math.sin(a) * r))
    return np.array(pts)


def resample(path, spacing):
    seglen = np.linalg.norm(np.diff(path, axis=0), axis=1)
    cum = np.r_[0, np.cumsum(seglen)]
    ds = np.arange(0, cum[-1], spacing)
    out = np.empty((len(ds), 3))
    for k in range(3):
        out[:, k] = np.interp(ds, cum, path[:, k])
    tang = np.gradient(out, axis=0)
    tang /= np.maximum(np.linalg.norm(tang, axis=1, keepdims=True), 1e-9)
    return out, tang


def light_string(colors, bulb='mini', turns=7.0, spacing=0.09, twinkle=1):
    path = spiral(turns, 0.03, 0.4, 2.22, 1600, swag=0.03, swag_count=5)
    wire = tube(path[::2], 0.0028, 6, caps=False)
    pts, tang = resample(path, spacing)
    rng = np.random.default_rng(len(colors) * 7 + int(spacing * 1000))
    if bulb == 'c9':
        geo = lathe([(0.0, 0.0), (0.011, 0.006), (0.0145, 0.018), (0.012, 0.03), (0.006, 0.038), (0.0, 0.041)], 14)
        socket = cylinder(0.0085, 0.012, 10).xf(T(0, -0.01, 0))
    elif bulb == 'fairy':
        geo = sphere(0.0075, 8, 6).xf(T(0, 0.006, 0))
        socket = None
    else:
        geo = lathe([(0.0, 0.0), (0.0055, 0.003), (0.0065, 0.011), (0.0045, 0.02), (0.0, 0.024)], 10)
        socket = cylinder(0.0048, 0.008, 8).xf(T(0, -0.007, 0))
    trs, rots, cols = [], [], []
    for i, (p, t) in enumerate(zip(pts, tang)):
        out_dir = np.array([p[0], 0.0, p[2]]); out_dir /= max(np.linalg.norm(out_dir), 1e-9)
        up = out_dir * 0.75 + np.array([0, 0.25, 0]) + rng.normal(0, 0.15, 3)
        up /= np.linalg.norm(up)
        side = np.cross(up, t); side /= max(np.linalg.norm(side), 1e-9)
        fwd = np.cross(side, up)
        m = np.eye(4); m[:3, 0] = side; m[:3, 1] = up; m[:3, 2] = fwd
        trs.append(p + out_dir * 0.006); rots.append(quat_from_matrix(m))
        c = lin(colors[i % len(colors)])
        cols.append((c[0], c[1], c[2], rng.uniform(0, 1)))
    bulb_mat = Material(f'bulb_{bulb}', (1, 1, 1, 1), metal=0.0, rough=0.25, emissive=(1, 1, 1), emissive_strength=7.0 if bulb != 'fairy' else 9.0, extras={'twinkle': twinkle, 'instanceColor': 'emissive'})
    nodes = [Node('wire', [(wire, Material('wire_green', (0.04, 0.09, 0.05, 1), metal=0.2, rough=0.6))]),
             Node('bulbs', [(geo, bulb_mat)], instances={'translation': trs, 'rotation': rots, 'color': cols}, extras={'role': 'lights', 'glowLights': 8})]
    if socket is not None:
        nodes.append(Node('sockets', [(socket, Material('socket', (0.05, 0.12, 0.07, 1), metal=0.1, rough=0.5))], instances={'translation': trs, 'rotation': rots}))
    return nodes


def garland(kind):
    path = spiral(4.5, 0.045, 0.45, 2.05, 1600, swag=0.07, swag_count=3, phase=1.3)
    rng = np.random.default_rng(11)
    if kind == 'pearl':
        pts, tang = resample(path, 0.024)
        bead = sphere(0.0095, 8, 5)
        scale = [(s, s, s) for s in rng.uniform(0.85, 1.1, len(pts))]
        return [Node('pearls', [(bead, Material('pearl_beads', (0.97, 0.94, 0.89, 1), metal=0.2, rough=0.22))], instances={'translation': pts, 'scale': scale}),
                Node('thread', [(tube(path[::3], 0.0012, 5, caps=False), Material('thread', (0.9, 0.86, 0.78, 1), rough=0.6))])]
    pts, tang = resample(path, 0.011)
    tuft_parts = []
    for k in range(6):
        a = k * math.pi / 6
        q = Part([(-0.0009, -0.036, 0), (0.0009, -0.036, 0), (0.0009, 0.036, 0), (-0.0009, 0.036, 0)], [(0, 0, 1)] * 4, [(0, 0), (1, 0), (1, 1), (0, 1)], [0, 1, 2, 0, 2, 3])
        tuft_parts.append(q.xf(M(RX(a), RZ(0.35 * math.sin(k * 2.1)))))
    tuft = Part.merge(tuft_parts)
    rots = []
    for p, t in zip(pts, tang):
        up = np.array([0, 1.0, 0]); side = np.cross(t, up); side /= max(np.linalg.norm(side), 1e-9); up = np.cross(side, t)
        m = np.eye(4); m[:3, 0] = t; m[:3, 1] = up; m[:3, 2] = side
        m = m @ RX(rng.uniform(0, math.pi))
        rots.append(quat_from_matrix(m))
    return [Node('tinsel', [(tuft, Material('tinsel_gold', (1.0, 0.8, 0.38, 1), metal=1.0, rough=0.18, double=True, extras={'sparkle': 1}))], instances={'translation': pts, 'rotation': rots}),
            Node('tinsel_core', [(tube(path[::3], 0.004, 6, caps=False), gold('tinsel_core', 0.3))])]

# ── Pırıl: kar baykuşu ───────────────────────────────────────────────

def piril():
    feather_body = Material('owl_feathers', (1, 1, 1, 1), rough=0.88, tex=tx.jpg(tx.owl_feathers(512, 0.65)), tex_mime='image/jpeg', extras={'sheen': 0.5})
    feather_wing = Material('owl_wing', (1, 1, 1, 1), rough=0.88, tex=tx.jpg(tx.owl_feathers(512, 1.4, seed=21)), tex_mime='image/jpeg', extras={'sheen': 0.5})
    face_mat = Material('owl_face', (0.99, 0.99, 1.0, 1), rough=0.9, extras={'sheen': 0.6})
    iris = Material('owl_iris', (1.0, 0.8, 0.12, 1), metal=0.0, rough=0.12, emissive=(0.25, 0.16, 0.0))
    pupil = Material('owl_pupil', (0.01, 0.01, 0.015, 1), metal=0.0, rough=0.05)
    shine = Material('owl_shine', (1, 1, 1, 1), emissive=(1, 1, 1), emissive_strength=3.0)
    beak_mat = Material('owl_beak', (0.15, 0.14, 0.13, 1), rough=0.35)
    claw = Material('owl_claw', (0.06, 0.06, 0.06, 1), rough=0.3)

    body_prof = [(0.0, 0.0), (0.05, 0.004), (0.085, 0.02), (0.105, 0.05), (0.112, 0.09), (0.106, 0.13), (0.092, 0.16), (0.078, 0.18), (0.07, 0.19), (0.0, 0.2)]
    body = lathe(body_prof, 40)
    body = displace(body, lambda p: 0.002 * math.sin(p[1] * 140 + math.atan2(p[2], p[0]) * 9))
    wings = []
    for side in (-1, 1):
        w = superellipsoid(0.04, 0.09, 0.075, 0.75, 22, 14).xf(M(T(side * 0.088, 0.1, -0.012), RZ(side * 0.12), RY(side * 0.12)))
        wings.append(w)
    tail = flatten(superellipsoid(0.04, 0.012, 0.05, 0.6, 10, 6)).xf(M(T(0, 0.025, -0.1), RX(0.5)))
    feet = []
    claws = []
    for side in (-1, 1):
        feet.append(displace(superellipsoid(0.026, 0.016, 0.03, 0.8, 14, 8), lambda p: 0.0015 * math.sin(p[0] * 600)).xf(T(side * 0.035, 0.008, 0.07)))
        for k in (-1, 0, 1):
            claws.append(cone(0.003, 0.012, 6).xf(M(T(side * 0.035 + k * 0.009, 0.004, 0.095), RX(math.pi / 2 + 0.6))))

    head_children = []
    head = sphere(0.088, 40, 28, squash=0.92)
    head = displace(head, lambda p: 0.0015 * math.sin(p[0] * 220) * math.cos(p[1] * 200))
    disc_face = superellipsoid(0.066, 0.058, 0.02, 0.9, 28, 14).xf(T(0, 0.004, 0.072))
    eyes = []
    pupils = []
    shines = []
    for side in (-1, 1):
        eyes.append(sphere(0.022, 24, 16).xf(M(T(side * 0.032, 0.01, 0.082), S(1, 1, 0.55))))
        pupils.append(sphere(0.0115, 18, 12).xf(M(T(side * 0.032, 0.01, 0.0935), S(1, 1, 0.4))))
        shines.append(sphere(0.0042, 10, 8).xf(T(side * 0.032 + 0.006, 0.018, 0.097)))
    beak = lathe([(0.0, 0.0), (0.008, 0.002), (0.006, -0.012), (0.0, -0.02)], 12).xf(M(T(0, -0.012, 0.092), RX(0.35)))
    brows = [tube(spline([(side * 0.01, 0.034, 0.088), (side * 0.032, 0.042, 0.088), (side * 0.054, 0.032, 0.078)], 10), 0.0035, 6) for side in (-1, 1)]
    eyes_node = Node('owl_eyes', [(Part.merge(eyes), iris), (Part.merge(pupils), pupil), (Part.merge(shines), shine)], translation=(0, 0, 0), extras={'role': 'blink'})
    # aksesuarlar (sahnede aşamaya göre görünür)
    knit_red = Material('scarf_knit', (1, 1, 1, 1), rough=0.95, tex=tx.jpg(tx.knit(256, (196, 22, 48), (243, 236, 224))), tex_mime='image/jpeg', extras={'sheen': 0.5})
    beanie = lathe([(0.0, 0.135), (0.03, 0.13), (0.06, 0.11), (0.08, 0.085), (0.088, 0.06), (0.09, 0.045)][::-1], 36).xf(T(0, -0.01, 0))
    brim = torus(0.088, 0.014, 40, 10).xf(T(0, 0.04, 0))
    pom = displace(sphere(0.03, 16, 12), lambda p: 0.004 * math.sin(p[0] * 300) * math.cos(p[1] * 280)).xf(T(0, 0.13, 0))
    beanie_node = Node('acc_beanie', [(Part.merge([beanie, brim]), knit_red), (pom, Material('pom_white', (0.97, 0.96, 0.94, 1), rough=1.0))], extras={'role': 'accessory', 'stage': 2})
    crown_parts = [(p.xf(M(T(0.0, 0.03, 0.0), RZ(-0.16))), m) for p, m in crown(0.62)]
    crown_node = Node('acc_crown', crown_parts, extras={'role': 'accessory', 'stage': 4})
    head_node = Node('owl_head', [(head, feather_body), (disc_face, face_mat), (beak, beak_mat), (Part.merge(brows), face_mat)], translation=(0, 0.25, 0.0),
                     children=[eyes_node, beanie_node, crown_node], extras={'role': 'head'})

    scarf_ring = torus(0.075, 0.018, 40, 10).xf(M(T(0, 0.19, 0.005), S(1, 0.9, 1)))
    tail1 = ribbon(spline([(0.03, 0.18, 0.075), (0.045, 0.13, 0.095), (0.05, 0.07, 0.1), (0.045, 0.03, 0.098)], 16), 0.034, 0.008, up=(0, 0, 1))
    tail2 = ribbon(spline([(-0.01, 0.18, 0.08), (-0.025, 0.14, 0.1), (-0.04, 0.1, 0.104)], 12), 0.03, 0.008, up=(0, 0, 1))
    fringe = [box(0.003, 0.014, 0.003).xf(T(0.045 + dx, 0.022, 0.098)) for dx in np.linspace(-0.014, 0.014, 6)]
    scarf_node = Node('acc_scarf', [(Part.merge([scarf_ring, tail1, tail2]), knit_red), (Part.merge(fringe), Material('fringe', (0.95, 0.92, 0.86, 1), rough=1.0))], extras={'role': 'accessory', 'stage': 1})
    lantern_parts = [(p.xf(M(T(0.17, 0.115 * 1.0, 0.06), S(1.0))), m) for p, m in lantern(2.2) if m.name != 'wire']
    lantern_node = Node('acc_lantern', lantern_parts, extras={'role': 'accessory', 'stage': 3, 'light': {'color': '#ffcf7a', 'intensity': 1.2, 'range': 1.4}})

    root = Node('piril', [(body, feather_body), (Part.merge(wings), feather_wing), (tail, feather_wing), (Part.merge(feet), feather_body), (Part.merge(claws), claw)],
                children=[head_node, scarf_node, lantern_node],
                extras={'role': 'character', 'name': 'Pırıl', 'stages': {'0': [], '1': ['acc_scarf'], '2': ['acc_scarf', 'acc_beanie'], '3': ['acc_scarf', 'acc_beanie', 'acc_lantern'], '4': ['acc_scarf', 'acc_lantern', 'acc_crown']}})
    return [root]
