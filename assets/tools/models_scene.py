"""Altı sahne: zemin, set parçaları, örneklenmiş orman/kamış/huş, ışık düzeni (rig) ve
yansıma ortam haritaları. Ağaç orijindedir; r < 2.3 m içi düz (y = 0) tutulur ki etek,
hediyeler ve Pırıl zemine otursun. Kamera yörüngesi rig.camera ile sınırlandırılır."""
from __future__ import annotations

import math
import random

import numpy as np

from glb import (M, Material, Node, Part, RX, RY, RZ, S, T, box, cone, cylinder, disc, displace, extrude, flatten, lathe,
                 quat_from_matrix, quat_y, smooth_normals, sphere, spline, superellipsoid, torus, tube)
import textures as tx
from models_items import bow, gold, lantern, lin

# ── Yardımcılar ──────────────────────────────────────────────────────

def smoothstep(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def polar_ground(radius, height_fn, rings=48, segs=96, uv_per_m=0.5, inner=0.0, color_fn=None):
    pos, uv, col = [], [], []
    radii = [inner + (radius - inner) * (i / rings) ** 1.6 for i in range(rings + 1)]
    for r in radii:
        for j in range(segs + 1):
            a = 2 * math.pi * j / segs
            x, z = r * math.cos(a), r * math.sin(a)
            y = height_fn(x, z, r, a)
            pos.append((x, y, z)); uv.append((x * uv_per_m, z * uv_per_m))
            col.append(color_fn(x, y, z, r) if color_fn else (1, 1, 1, 1))
    idx = []
    w = segs + 1
    for i in range(rings):
        for j in range(segs):
            a, b, c, d = i * w + j, i * w + j + 1, (i + 1) * w + j, (i + 1) * w + j + 1
            if i == 0 and inner == 0.0:
                idx += [a, d, c]
            else:
                idx += [a, c, b, b, c, d]
    pos = np.array(pos)
    return Part(pos, smooth_normals(pos, idx), uv, idx, col)


def value_noise(seed=0):
    rng = np.random.default_rng(seed)
    grid = rng.random((64, 64))

    def f(x, z, scale=1.0):
        x, z = x * scale, z * scale
        xi, zi = int(math.floor(x)), int(math.floor(z))
        fx, fz = x - xi, z - zi
        fx, fz = fx * fx * (3 - 2 * fx), fz * fz * (3 - 2 * fz)
        g = lambda i, j: grid[i % 64, j % 64]
        return (g(xi, zi) * (1 - fx) + g(xi + 1, zi) * fx) * (1 - fz) + (g(xi, zi + 1) * (1 - fx) + g(xi + 1, zi + 1) * fx) * fz
    return f


def conifer_lowpoly(snow=True):
    """Uzak orman için hafif köknar: sarkık kenarlı, düzensiz katmanlar + kar başlıkları (köşe renkleri)."""
    parts = []
    tiers = 6
    for k in range(tiers):
        y0 = 0.2 + k * 0.15
        r = 0.44 * (1 - k / (tiers + 0.4)) + 0.04
        hgt = 0.32 - k * 0.014
        seg = 9
        prof = [(r, 0.0), (r * 0.55, hgt * 0.45), (0.0005, hgt)]
        c = lathe([(0.0, 0.0)] + prof, seg)
        # dal uçları: kenar noktalarını açıya göre girintili yap
        c = Part(c.pos.copy(), c.nrm, c.uv, c.idx)
        for i, p in enumerate(c.pos):
            a = math.atan2(p[2], p[0])
            rr = math.hypot(p[0], p[2])
            if rr > r * 0.5:
                jag = 1 + 0.16 * math.sin(a * 7 + k * 1.3) + 0.06 * math.sin(a * 13 + k)
                c.pos[i, 0] *= jag; c.pos[i, 2] *= jag
                c.pos[i, 1] -= 0.04 * (rr / r) * (0.5 + 0.5 * math.sin(a * 7 + k * 1.3))
        c = Part(c.pos, smooth_normals(c.pos, c.idx), c.uv, c.idx).xf(T(0, y0, 0))
        col = []
        for p, n in zip(c.pos, c.nrm):
            top = (p[1] - y0) / max(hgt, 1e-3)
            white = snow and (n[1] > 0.3) and (top > 0.12 + 0.3 * math.sin(math.atan2(p[2], p[0]) * 5 + k) ** 2)
            shade = 0.06 + 0.035 * k / tiers
            col.append((0.9, 0.94, 1.0, 1) if white else (shade * 0.8, shade * 2.4, shade * 1.5, 1))
        c.col = np.array(col, np.float32)
        parts.append(c)
    trunk = cylinder(0.05, 0.3, 6)
    trunk.col = np.tile(np.array([0.22, 0.14, 0.08, 1], np.float32), (len(trunk.pos), 1))
    parts.append(trunk)
    return Part.merge(parts)


def ring_instances(rng, count, r0, r1, s0, s1, avoid=None, y_fn=None):
    trs, rots, scs = [], [], []
    tries = 0
    while len(trs) < count and tries < count * 40:
        tries += 1
        a = rng.uniform(0, 2 * math.pi); r = math.sqrt(rng.uniform(r0 * r0, r1 * r1))
        x, z = r * math.cos(a), r * math.sin(a)
        if avoid and avoid(x, z):
            continue
        s = rng.uniform(s0, s1)
        y = y_fn(x, z) if y_fn else 0.0
        trs.append((x, y - 0.05 * s, z)); rots.append(quat_y(rng.uniform(0, 6.28))); scs.append((s * rng.uniform(0.85, 1.15), s, s * rng.uniform(0.85, 1.15)))
    return {'translation': trs, 'rotation': rots, 'scale': scs}


def snow_mat(name='snow_ground', tint=(236, 244, 252), uv=None, seed=11):
    return Material(name, (1, 1, 1, 1), rough=0.86, tex=tx.jpg(tx.snow(512, tint, seed)), tex_mime='image/jpeg', extras={'snow': True, 'ground': True})


def rig_node(rig):
    return Node('rig', extras={'role': 'rig', 'rig': rig})


def gable_house(w, d, h, roof_h, wall_tint, seed, windows=True):
    """Yarım ahşap köy evi: duvarlar, ahşap çatkı, kiremit çatı + kar, baca, pencereler, kapı ve çelenk."""
    rnd = random.Random(seed)
    parts = {}
    walls = box(w, h, d, 0.6).xf(T(0, h / 2, 0))
    walls.col = np.tile(np.array(list(wall_tint) + [1], np.float32), (len(walls.pos), 1))
    parts['walls'] = [walls]
    gable = extrude([(-w / 2, 0), (w / 2, 0), (0, roof_h)], d * 0.98).xf(T(0, h, 0))
    gable.col = np.tile(np.array(list(wall_tint) + [1], np.float32), (len(gable.pos), 1))
    parts['walls'].append(gable)
    timber = []
    for x in np.linspace(-w / 2 + 0.06, w / 2 - 0.06, 5):
        timber.append(box(0.12, h, 0.06).xf(T(x, h / 2, d / 2 + 0.02)))
    timber.append(box(w + 0.1, 0.14, 0.07).xf(T(0, h * 0.5, d / 2 + 0.025)))
    timber.append(box(w + 0.1, 0.16, 0.07).xf(T(0, h - 0.05, d / 2 + 0.025)))
    for sgn in (-1, 1):
        timber.append(box(0.1, math.hypot(w / 2, h * 0.5), 0.06).xf(M(T(sgn * w / 4, h * 0.25, d / 2 + 0.03), RZ(sgn * math.atan2(w / 2, h * 0.5)))))
    parts['timber'] = timber
    over = 0.35
    slope = math.atan2(roof_h, w / 2)
    L = math.hypot(w / 2, roof_h) + over
    roof = []
    snow = []
    for sgn in (-1, 1):
        m = M(T(0, h + roof_h, 0), RZ(-sgn * slope), T(sgn * L / 2, 0, 0))
        roof.append(box(L, 0.12, d + over * 2, 0.8).xf(M(m, T(0, 0.02, 0))))
        snow.append(superellipsoid(L / 2 + 0.03, 0.09, d / 2 + over + 0.04, 0.2, 16, 8).xf(M(m, T(0, 0.12, 0))))
    parts['roof'] = roof
    parts['snow'] = snow
    cx = rnd.uniform(-w * 0.25, w * 0.25)
    chim_h = roof_h + 0.9
    parts['brick'] = [box(0.5, chim_h, 0.5, 1.2).xf(T(cx, h + chim_h / 2, -d * 0.15))]
    parts['snow'].append(superellipsoid(0.3, 0.08, 0.3, 0.3, 10, 6).xf(T(cx, h + chim_h + 0.04, -d * 0.15)))
    smoke = (cx, h + chim_h + 0.15, -d * 0.15)
    wins = []
    if windows:
        for x in (-w * 0.28, w * 0.28):
            wins.append(box(0.62, 0.82, 0.04).xf(T(x, h * 0.58, d / 2 + 0.03)))
        for z in (-d * 0.2, d * 0.2):
            wins.append(box(0.04, 0.8, 0.6).xf(T(w / 2 + 0.03, h * 0.58, z)))
            wins.append(box(0.04, 0.8, 0.6).xf(T(-w / 2 - 0.03, h * 0.58, z)))
        wins.append(box(0.5, 0.5, 0.04).xf(T(0, h + roof_h * 0.38, d / 2 + 0.02)))
    parts['windows'] = wins
    parts['door'] = [box(0.9, 1.7, 0.08, 1).xf(T(0, 0.85, d / 2 + 0.04))]
    wreath = [torus(0.2, 0.06, 20, 8).xf(M(T(0, 1.35, d / 2 + 0.11), RX(math.pi / 2)))]
    parts['wreath'] = wreath
    parts['bow'] = [bow(0.08, 0.035).xf(T(0, 1.15, d / 2 + 0.13))]
    sills = [superellipsoid(0.36, 0.04, 0.08, 0.3, 10, 6).xf(T(x, h * 0.58 - 0.44, d / 2 + 0.08)) for x in (-w * 0.28, w * 0.28)]
    parts['snow'] += sills
    return parts, smoke


# ── Sahneler ─────────────────────────────────────────────────────────

def scene_aurora():
    rng = np.random.default_rng(1)
    vn = value_noise(1)

    def h(x, z, r, a):
        dunes = 0.35 * math.sin(a * 3 + r * 0.35) + 0.5 * (vn(x, z, 0.18) - 0.5) + 0.25 * (vn(x, z, 0.6) - 0.5)
        far = smoothstep(18, 40, r) * (2.5 + 3.5 * vn(x, z, 0.05))
        return smoothstep(2.4, 10, r) * dunes + far

    ground = polar_ground(46, h, 56, 120, 0.35, color_fn=lambda x, y, z, r: (0.9 + 0.1 * min(1, y + 0.6), 0.93 + 0.07 * min(1, y + 0.6), 1.0, 1))
    hfn = lambda x, z: h(x, z, math.hypot(x, z), math.atan2(z, x))
    forest = ring_instances(rng, 150, 15, 38, 1.8, 4.6, y_fn=hfn)
    rocks = []
    for k in range(7):
        a = rng.uniform(0, 6.28); r = rng.uniform(8, 13)
        x, z = r * math.cos(a), r * math.sin(a)
        rock = displace(sphere(1.0, 14, 10, squash=0.6), lambda p, s=k: 0.18 * math.sin(p[0] * 3 + s) * math.cos(p[2] * 2.6 + s))
        col = [(0.95, 0.97, 1.0, 1) if n[1] > 0.45 else (0.22, 0.24, 0.28, 1) for n in rock.nrm]
        rock.col = np.array(col, np.float32)
        s = rng.uniform(0.5, 1.3)
        rocks.append(rock.xf(M(T(x, hfn(x, z) - 0.15, z), RY(rng.uniform(0, 6)), S(s * 1.3, s, s))))
    lanterns = []
    points = []
    for k in range(5):
        a = k * 2 * math.pi / 5 + 0.5; r = 3.6 + 0.4 * (k % 2)
        x, z = r * math.cos(a), r * math.sin(a)
        for part, mat in lantern(4.0):
            lanterns.append((part.xf(T(x, 0.0975 * 4.0, z)), mat))
        points.append({'pos': [x, 0.35, z], 'color': '#ffcf7a', 'intensity': 1.1, 'range': 2.6, 'flicker': 0.25})
    nodes = [
        Node('ground', [(ground, snow_mat())], extras={'role': 'ground'}),
        Node('forest', [(conifer_lowpoly(), Material('forest', (1, 1, 1, 1), rough=0.9))], instances=forest),
        Node('rocks', [(Part.merge(rocks), Material('rock', (1, 1, 1, 1), rough=0.85))]),
        Node('lanterns', lanterns),
        rig_node({
            'sky': {'kind': 'aurora', 'moon': [-0.45, 0.55, -0.7]},
            'sun': {'dir': [-0.45, 0.62, -0.64], 'color': '#a9c4ff', 'intensity': 0.9, 'shadow': True},
            'hemi': {'sky': '#3a5a8c', 'ground': '#0c1424', 'intensity': 0.55},
            'fill': {'dir': [0.2, 0.4, 0.9], 'color': '#5cf2b0', 'intensity': 0.28},
            'points': points,
            'fog': {'color': '#0b1d3a', 'density': 0.028},
            'camera': {'target': [0, 1.15, 0], 'distance': 5.4, 'min': 2.4, 'max': 7.2, 'minElev': -4, 'maxElev': 40, 'yaw': 0.35},
            'emitters': {},
            'exposure': 1.0,
        }),
    ]
    return nodes, 'aurora'


def scene_winter_village():
    rng = np.random.default_rng(2)
    vn = value_noise(2)

    def h(x, z, r, a):
        return smoothstep(9, 22, r) * 0.8 * (vn(x, z, 0.12) - 0.3) + smoothstep(22, 40, r) * 3.0 * vn(x, z, 0.06)

    ground = polar_ground(44, h, 50, 120, 0.35)
    # Meydan: taş kaldırım halkası
    curb = []
    for k in range(60):
        a = k * 2 * math.pi / 60
        curb.append(superellipsoid(0.17, 0.08, 0.11, 0.35, 8, 6).xf(M(T(math.cos(a) * 2.75, 0.03, math.sin(a) * 2.75), RY(-a + rng.uniform(-0.1, 0.1)))))
    houses = {}
    smoke = []
    points = []
    tints = [(0.93, 0.87, 0.74), (0.86, 0.8, 0.7), (0.95, 0.9, 0.82), (0.78, 0.72, 0.66), (0.9, 0.8, 0.68)]
    angles = np.linspace(0, 2 * math.pi, 10)[:-1] + 0.2
    for k, a in enumerate(angles):
        r = rng.uniform(12.5, 16)
        w, d, hh = rng.uniform(3.4, 4.6), rng.uniform(3.2, 4.0), rng.uniform(2.6, 3.4)
        parts, sm = gable_house(w, d, hh, rng.uniform(1.5, 2.1), tints[k % len(tints)], k)
        x, z = r * math.cos(a), r * math.sin(a)
        yaw = -a - math.pi / 2
        m = M(T(x, h(x, z, r, a) - 0.05, z), RY(yaw))
        for key, plist in parts.items():
            houses.setdefault(key, []).extend(p.xf(m) for p in plist)
        smoke.append(list((m @ np.array([*sm, 1.0]))[:3]))
        if k % 2 == 0:
            front = m @ np.array([0, 1.4, 2.4, 1.0])
            points.append({'pos': list(front[:3]), 'color': '#ffb86b', 'intensity': 1.4, 'range': 6.0, 'flicker': 0.05})
    posts = []
    lamps = []
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4
        x, z = 8.4 * math.cos(a), 8.4 * math.sin(a)
        posts.append(Part.merge([cylinder(0.06, 2.8, 10).xf(T(x, 0, z)), cylinder(0.14, 0.2, 10).xf(T(x, 0, z)), torus(0.1, 0.02, 12, 6).xf(T(x, 2.4, z))]))
        for part, mat in lantern(6.0):
            lamps.append((part.xf(T(x, 2.8 + 0.0975 * 6.0, z)), mat))
        points.append({'pos': [x, 3.0, z], 'color': '#ffcf7a', 'intensity': 2.2, 'range': 8.0, 'flicker': 0.08})
    fence = []
    for k in range(40):
        a = math.pi * 0.95 + k * 0.035
        r = 10.2
        x, z = r * math.cos(a), r * math.sin(a)
        fence.append(box(0.09, 0.9 + 0.08 * (k % 2), 0.05).xf(M(T(x, 0.45, z), RY(-a))))
    for yy in (0.35, 0.7):
        pts = [(10.2 * math.cos(math.pi * 0.95 + t * 0.035 * 39), yy, 10.2 * math.sin(math.pi * 0.95 + t * 0.035 * 39)) for t in np.linspace(0, 1, 30)]
        fence.append(tube(pts, 0.03, 6))
    forest = ring_instances(rng, 100, 22, 38, 2.2, 5.0, y_fn=lambda x, z: h(x, z, math.hypot(x, z), 0))
    wall_tex = tx.jpg(tx.plaster(256))
    nodes = [
        Node('ground', [(ground, snow_mat()), (Part.merge(curb), Material('cobble', (0.52, 0.5, 0.5, 1), rough=0.8))], extras={'role': 'ground'}),
        Node('houses', [
            (Part.merge(houses['walls']), Material('plaster', (1, 1, 1, 1), rough=0.9, tex=wall_tex, tex_mime='image/jpeg')),
            (Part.merge(houses['timber']), Material('timber', (0.24, 0.15, 0.09, 1), rough=0.8)),
            (Part.merge(houses['roof']), Material('shingles', (1, 1, 1, 1), rough=0.85, tex=tx.jpg(tx.roof_shingles()), tex_mime='image/jpeg')),
            (Part.merge(houses['snow']), Material('roof_snow', (0.96, 0.98, 1.0, 1), rough=0.8, extras={'snow': True})),
            (Part.merge(houses['brick']), Material('brick', (0.55, 0.26, 0.2, 1), rough=0.9)),
            (Part.merge(houses['windows']), Material('windows', (1, 1, 1, 1), rough=0.3, tex=tx.jpg(tx.window_glow()), tex_mime='image/jpeg', emissive=(1, 1, 1), emissive_tex=tx.jpg(tx.window_glow()), emissive_strength=2.2)),
            (Part.merge(houses['door']), Material('door', (0.36, 0.2, 0.11, 1), rough=0.7, tex=tx.jpg(tx.planks(256, (120, 70, 40))), tex_mime='image/jpeg')),
            (Part.merge(houses['wreath']), Material('wreath', (0.08, 0.26, 0.14, 1), rough=0.95)),
            (Part.merge(houses['bow']), Material('wreath_bow', (0.75, 0.08, 0.14, 1), rough=0.5)),
        ]),
        Node('lamps', [(Part.merge(posts), Material('iron', (0.06, 0.07, 0.08, 1), metal=0.8, rough=0.45))] + lamps),
        Node('fence', [(Part.merge(fence), Material('fence_wood', (0.42, 0.3, 0.2, 1), rough=0.85))]),
        Node('forest', [(conifer_lowpoly(), Material('forest', (1, 1, 1, 1), rough=0.9))], instances=forest),
        rig_node({
            'sky': {'kind': 'night', 'moon': [0.5, 0.5, -0.7]},
            'sun': {'dir': [0.5, 0.6, -0.62], 'color': '#9fb4e8', 'intensity': 0.55, 'shadow': True},
            'hemi': {'sky': '#28304c', 'ground': '#1a1410', 'intensity': 0.5},
            'fill': {'dir': [0.0, 0.3, 1.0], 'color': '#ffb86b', 'intensity': 0.25},
            'points': points[:8],
            'fog': {'color': '#141a2e', 'density': 0.03},
            'camera': {'target': [0, 1.15, 0], 'distance': 5.6, 'min': 2.4, 'max': 7.4, 'minElev': -4, 'maxElev': 40, 'yaw': -0.3},
            'emitters': {'smoke': smoke},
            'exposure': 1.05,
        }),
    ]
    return nodes, 'winter_village'


def stocking(color_hex):
    pts = [(0.0, 0.0), (0.12, 0.0), (0.12, -0.28), (0.13, -0.33), (0.2, -0.36), (0.24, -0.42), (0.2, -0.47), (0.05, -0.47), (-0.01, -0.42), (0.0, -0.36)]
    from glb import inflate
    body = inflate(pts, 0.035, 6, center=(0.07, -0.36))
    cuff = superellipsoid(0.08, 0.05, 0.045, 0.4, 14, 8).xf(T(0.06, -0.02, 0))
    return body, cuff


def scene_cozy_cabin():
    rng = np.random.default_rng(3)
    half = 5.85
    floor = box(half * 2, 0.1, half * 2, 0.5).xf(T(0, -0.05, 0))
    rug = superellipsoid(1.9, 0.008, 1.9, 0.12, 32, 4).xf(T(0, 0.006, 0))
    rug.uv = (rug.pos[:, [0, 2]] / 3.8 + 0.5)
    # Kütük duvarlar (örneklenmiş)
    log = cylinder(0.16, 1.0, 14, caps=True).xf(M(RZ(math.pi / 2), T(0, -0.5, 0)))
    log.uv[:, 0] *= 3; log.uv[:, 1] *= 8
    trs, rots, scs = [], [], []
    for wall in range(4):
        a = wall * math.pi / 2
        for k in range(12):
            y = 0.16 + k * 0.3
            d = half + 0.16
            x, z = math.cos(a) * d, math.sin(a) * d
            trs.append((x, y, z)); rots.append(quat_y(-a + math.pi / 2)); scs.append((half * 2 + 0.7, 1.0, 1.0))
    ceiling = box(half * 2 + 0.4, 0.12, half * 2 + 0.4, 0.5).xf(T(0, 3.66, 0))
    beams = [box(0.26, 0.3, half * 2 + 0.3).xf(T(x, 3.45, 0)) for x in (-3.6, -1.2, 1.2, 3.6)]
    # Şömine (-Z duvarı, solda)
    fx, fz = -2.7, -half + 0.45
    stone = [box(2.6, 0.28, 1.0, 1.0).xf(T(fx, 0.14, fz + 0.05)),
             box(0.6, 1.35, 0.9, 1.0).xf(T(fx - 1.0, 0.95, fz)), box(0.6, 1.35, 0.9, 1.0).xf(T(fx + 1.0, 0.95, fz)),
             box(2.6, 0.55, 0.9, 1.0).xf(T(fx, 1.85, fz)), box(2.0, 1.6, 0.7, 1.0).xf(T(fx, 2.9, fz - 0.1))]
    firebox = box(1.4, 1.35, 0.1).xf(T(fx, 0.95, fz - 0.4))
    mantel = box(2.9, 0.14, 0.42, 1.0).xf(T(fx, 2.18, fz + 0.12))
    fire_logs = [cylinder(0.09, 0.9, 10).xf(M(T(fx + dx, 0.38, fz - 0.05 + dz), RY(ry), RZ(math.pi / 2), T(0, -0.45, 0))) for dx, dz, ry in ((0, 0.05, 0.1), (0.05, -0.12, -0.25), (0, 0.0, 1.4))]
    flames = []
    for k in range(5):
        x = fx + (k - 2) * 0.17
        hgt = 0.55 + 0.25 * math.sin(k * 1.7) ** 2
        for ry in (0.0, 1.1, -1.1):
            q = Part([(-0.16, 0, 0), (0.16, 0, 0), (0.16, hgt, 0), (-0.16, hgt, 0)], [(0, 0, 1)] * 4, [(0, 1), (1, 1), (1, 0), (0, 0)], [0, 1, 2, 0, 2, 3])
            flames.append(q.xf(M(T(x, 0.42, fz - 0.02), RY(ry))))
    candles = []
    for k, dx in enumerate((-1.1, -0.85, 0.9, 1.15)):
        hgt = 0.18 + 0.08 * (k % 2)
        candles.append((cylinder(0.035, hgt, 12).xf(T(fx + dx, 2.25, fz + 0.12)), hgt))
    candle_parts = [c for c, _ in candles]
    candle_flames = [lathe([(0.0, 0.0), (0.012, 0.012), (0.01, 0.028), (0.0, 0.05)], 10).xf(T(fx + dx, 2.25 + hgt + 0.005, fz + 0.12)) for (c, hgt), dx in zip(candles, (-1.1, -0.85, 0.9, 1.15))]
    stockings, cuffs = [], []
    for k, dx in enumerate((-0.6, 0.0, 0.6)):
        b, c = stocking('#a3122b')
        stockings.append(b.xf(T(fx + dx - 0.06, 2.1, fz + 0.36)))
        cuffs.append(c.xf(T(fx + dx - 0.06, 2.1, fz + 0.36)))
    # Pencere (+X duvarı)
    wx = half - 0.02
    frame = [box(0.12, 1.5, 0.1).xf(T(wx, 1.65, z)) for z in (-0.8, 0.8)] + [box(0.12, 0.1, 1.7).xf(T(wx, y, 0)) for y in (0.9, 2.4)] + [box(0.08, 1.5, 0.05).xf(T(wx - 0.02, 1.65, 0)), box(0.08, 0.05, 1.6).xf(T(wx - 0.02, 1.65, 0))]
    pane = box(0.02, 1.45, 1.55).xf(T(wx + 0.06, 1.65, 0))
    sill_snow = superellipsoid(0.12, 0.05, 0.8, 0.3, 10, 6).xf(T(wx + 0.06, 0.95, 0))
    # Koltuk ve sehpa (köşe)
    chair = []
    cx, cz, cyaw = 4.35, 4.1, -math.pi * 0.75
    cm = M(T(cx, 0, cz), RY(cyaw))
    chair.append(superellipsoid(0.55, 0.16, 0.5, 0.3, 20, 10).xf(M(cm, T(0, 0.48, 0))))
    chair.append(superellipsoid(0.55, 0.42, 0.14, 0.3, 20, 10).xf(M(cm, T(0, 0.92, -0.42))))
    for sx in (-1, 1):
        chair.append(superellipsoid(0.13, 0.28, 0.5, 0.35, 12, 8).xf(M(cm, T(sx * 0.58, 0.62, 0))))
    legs = [cylinder(0.035, 0.32, 8).xf(M(cm, T(sx * 0.52, 0, sz * 0.42))) for sx in (-1, 1) for sz in (-1, 1)]
    blanket = superellipsoid(0.5, 0.04, 0.32, 0.2, 14, 6).xf(M(cm, T(0.05, 0.66, 0.05), RZ(0.1)))
    table = [cylinder(0.32, 0.05, 24).xf(T(3.05, 0.58, 5.0)), cylinder(0.05, 0.58, 10).xf(T(3.05, 0, 5.0)), cylinder(0.2, 0.04, 16).xf(T(3.05, 0, 5.0))]
    mug = [lathe([(0.0, 0.0), (0.045, 0.0), (0.05, 0.1), (0.044, 0.1), (0.04, 0.012), (0.0, 0.012)], 18).xf(T(3.0, 0.63, 4.95)), torus(0.03, 0.008, 14, 6).xf(M(T(3.055, 0.68, 4.95), RX(math.pi / 2)))]
    cocoa = disc(0.042, 16).xf(T(3.0, 0.715, 4.95))
    books = [box(0.22, 0.04, 0.16).xf(M(T(3.15, 0.63 + 0.042 * k, 5.1), RY(0.2 * k))) for k in range(3)]
    # Odun yığını
    wood_tr, wood_rot, wood_sc = [], [], []
    for row in range(4):
        for k in range(5 - row):
            wood_tr.append((-4.9 + k * 0.2 + row * 0.1, 0.1 + row * 0.18, -4.6))
            wood_rot.append(quat_from_matrix(RY(math.pi / 2)))
            wood_sc.append((0.62, 0.62, 0.62))
    # Duvar çelengi (+X duvarı, pencerenin solu)
    wreath = displace(torus(0.38, 0.11, 32, 10), lambda p: 0.025 * math.sin(p[0] * 40) * math.cos(p[2] * 37)).xf(M(T(wx - 0.12, 2.0, -2.6), RZ(math.pi / 2)))
    berries = [sphere(0.025, 8, 6).xf(T(wx - 0.24, 2.0 + 0.38 * math.sin(a), -2.6 + 0.38 * math.cos(a))) for a in np.linspace(0, 2 * math.pi, 15)[:-1]]
    wbow = bow(0.13, 0.06).xf(M(T(wx - 0.24, 1.62, -2.6), RY(-math.pi / 2)))
    plaid = tx.Image.fromarray(np.uint8(np.clip(
        (np.array(tx.stripes(256, (160, 30, 40), (60, 20, 24), 0.35, 6))[..., :3].astype(np.float32) * 0.6 +
         np.array(tx.stripes(256, (160, 30, 40), (60, 20, 24), 0.35, 6)).transpose(1, 0, 2)[..., :3].astype(np.float32) * 0.4), 0, 255)))
    fire_point = [fx, 0.8, fz + 0.5]
    nodes = [
        Node('floor', [(floor, Material('planks', (1, 1, 1, 1), rough=0.6, tex=tx.jpg(tx.planks(512, (128, 84, 52))), tex_mime='image/jpeg')),
                       (rug, Material('kilim', (1, 1, 1, 1), rough=0.95, tex=tx.jpg(tx.kilim(512)), tex_mime='image/jpeg', extras={'sheen': 0.3}))], extras={'role': 'ground'}),
        Node('log_walls', [(log, Material('logs', (1, 1, 1, 1), rough=0.82, tex=tx.jpg(tx.bark(256, 512)), tex_mime='image/jpeg'))], instances={'translation': trs, 'rotation': rots, 'scale': scs}),
        Node('ceiling', [(Part.merge([ceiling] + beams), Material('ceiling_wood', (0.5, 0.36, 0.24, 1), rough=0.75, tex=tx.jpg(tx.planks(256, (110, 72, 44))), tex_mime='image/jpeg'))]),
        Node('fireplace', [(Part.merge(stone), Material('stone', (1, 1, 1, 1), rough=0.9, tex=tx.jpg(tx.stone(512)), tex_mime='image/jpeg')),
                           (firebox, Material('soot', (0.03, 0.025, 0.02, 1), rough=1.0, emissive=(0.25, 0.08, 0.02))),
                           (mantel, Material('mantel', (0.32, 0.2, 0.12, 1), rough=0.6)),
                           (Part.merge(fire_logs), Material('firelogs', (0.25, 0.15, 0.09, 1), rough=0.9, emissive=(0.35, 0.08, 0.01), extras={'flicker': 0.5})),
                           (Part.merge(flames), Material('fire', (1, 1, 1, 1), rough=1.0, tex=tx.png(tx.flame()), alpha='BLEND', emissive=(1, 1, 1), emissive_tex=tx.png(tx.flame()), emissive_strength=4.0, double=True, extras={'additive': True, 'flicker': 0.8, 'flame': True})),
                           (Part.merge(candle_parts), Material('candles', (0.95, 0.9, 0.8, 1), rough=0.6, emissive=(0.2, 0.12, 0.04))),
                           (Part.merge(candle_flames), Material('candle_flame', (1.0, 0.8, 0.45, 1), emissive=(1.0, 0.65, 0.25), emissive_strength=6.0, extras={'flicker': 0.6})),
                           (Part.merge(stockings), Material('stocking', (1, 1, 1, 1), rough=0.95, tex=tx.jpg(tx.knit(128, (196, 22, 48), (243, 236, 224))), tex_mime='image/jpeg')),
                           (Part.merge(cuffs), Material('stocking_cuff', (0.97, 0.96, 0.94, 1), rough=1.0))]),
        Node('window', [(Part.merge(frame), Material('window_frame', (0.3, 0.19, 0.11, 1), rough=0.7)),
                        (pane, Material('night_pane', (0.2, 0.3, 0.5, 1), rough=0.1, emissive=(0.18, 0.28, 0.5), emissive_strength=1.5)),
                        (sill_snow, Material('sill_snow', (0.95, 0.97, 1.0, 1), rough=0.8))]),
        Node('furniture', [(Part.merge(chair), Material('armchair', (1, 1, 1, 1), rough=0.85, tex=tx.jpg(plaid), tex_mime='image/jpeg', extras={'sheen': 0.5})),
                           (Part.merge(legs + table), Material('furniture_wood', (0.3, 0.19, 0.11, 1), rough=0.55)),
                           (blanket, Material('blanket', (1, 1, 1, 1), rough=0.95, tex=tx.jpg(tx.knit(128)), tex_mime='image/jpeg')),
                           (Part.merge(mug), Material('mug', (0.85, 0.15, 0.2, 1), rough=0.3)), (cocoa, Material('cocoa', (0.25, 0.13, 0.07, 1), rough=0.2)),
                           (Part.merge(books), Material('books', (0.2, 0.3, 0.45, 1), rough=0.7))]),
        Node('firewood', [(cylinder(0.08, 0.8, 10).xf(M(RZ(math.pi / 2), T(0, -0.4, 0))), Material('firewood', (0.38, 0.24, 0.14, 1), rough=0.9))], instances={'translation': wood_tr, 'rotation': wood_rot, 'scale': wood_sc}),
        Node('wreath', [(wreath, Material('wreath_green', (0.06, 0.22, 0.12, 1), rough=0.95)), (Part.merge(berries), Material('berries', (0.75, 0.05, 0.1, 1), rough=0.3)),
                        (wbow, Material('wreath_bow_red', (0.7, 0.06, 0.12, 1), rough=0.55))]),
        rig_node({
            'sky': {'kind': 'interior'},
            'sun': {'dir': [0.9, 0.35, 0.15], 'color': '#7d96c8', 'intensity': 0.3, 'shadow': False},
            'hemi': {'sky': '#5a3a24', 'ground': '#1a0f08', 'intensity': 0.45},
            'fill': {'dir': [0.0, 0.5, 1.0], 'color': '#ffcf9a', 'intensity': 0.18},
            'points': [{'pos': fire_point, 'color': '#ff8a3d', 'intensity': 6.0, 'range': 11.0, 'flicker': 0.35, 'shadow': True},
                       {'pos': [fx, 2.6, fz + 0.3], 'color': '#ffc27a', 'intensity': 1.2, 'range': 3.5, 'flicker': 0.2},
                       {'pos': [4.0, 2.6, 3.8], 'color': '#ffd9a0', 'intensity': 0.9, 'range': 5.0, 'flicker': 0.0},
                       {'pos': [wx - 0.5, 1.7, 0.0], 'color': '#8fb0ff', 'intensity': 0.7, 'range': 4.0, 'flicker': 0.0}],
            'fog': {'color': '#1d120b', 'density': 0.012},
            'camera': {'target': [0, 1.15, 0], 'distance': 4.6, 'min': 2.2, 'max': 5.3, 'minElev': -4, 'maxElev': 22, 'yaw': 0.02},
            'emitters': {'embers': [[fx, 0.5, fz - 0.05, 0.5]]},
            'exposure': 1.1,
        }),
    ]
    return nodes, 'cozy_cabin'


def scene_frozen_lake():
    rng = np.random.default_rng(4)
    vn = value_noise(4)

    def island(x, z, r, a):
        if r < 2.25:
            return 0.0
        if r < 3.2:
            return -0.32 * smoothstep(2.25, 3.2, r) + 0.06 * (vn(x, z, 1.4) - 0.5) * smoothstep(2.25, 2.6, r)
        return -0.32

    isl = polar_ground(3.3, island, 16, 96, 0.5)
    ice = polar_ground(34, lambda x, z, r, a: -0.3, 30, 120, 0.12, inner=3.0)
    shore = polar_ground(60, lambda x, z, r, a: -0.3 + smoothstep(33, 40, r) * (0.8 + 1.6 * vn(x, z, 0.15)) + smoothstep(40, 60, r) * 4 * vn(x, z, 0.05), 26, 120, 0.3, inner=33)
    mountains = []
    for k in range(72):
        a = k * 2 * math.pi / 72
        hgt = 14 + 12 * vn(math.cos(a) * 8, math.sin(a) * 8, 0.6) + 6 * math.sin(a * 5) ** 2
        mountains.append((a, hgt))
    mpos, muv, midx = [], [], []
    for k, (a, hgt) in enumerate(mountains + [mountains[0]]):
        ca, sa = math.cos(a + (2 * math.pi if k == 72 else 0)), math.sin(a)
        for ring, (rr, yy) in enumerate(((95, -1), (82, hgt), (70, -1))):
            mpos.append((rr * math.cos(a), yy, rr * math.sin(a))); muv.append((k / 72 * 6, 1 - (yy + 1) / 40))
    for k in range(72):
        for ring in range(2):
            a0 = k * 3 + ring; b0 = (k + 1) * 3 + ring
            midx += [a0, b0, a0 + 1, a0 + 1, b0, b0 + 1]
    mpos = np.array(mpos)
    mountain_part = Part(mpos, smooth_normals(mpos, midx), muv, midx)
    # İskele
    planks = []
    for k in range(26):
        planks.append(box(0.16, 0.05, 1.1).xf(M(T(2.3 + k * 0.2, -0.12, 0.0), RY(rng.uniform(-0.03, 0.03)))))
    posts = [cylinder(0.06, 0.6, 8).xf(T(2.4 + k * 1.3, -0.5, sz * 0.5)) for k in range(5) for sz in (-1, 1)]
    dock_lamps = []
    points = []
    for k, (x, z) in enumerate(((5.0, 0.55), (7.4, -0.55))):
        dock_lamps.append((cylinder(0.04, 0.9, 8).xf(T(x, -0.1, z))))
    lamp_parts = []
    for x, z in ((5.0, 0.55), (7.4, -0.55)):
        for part, mat in lantern(5.0):
            lamp_parts.append((part.xf(T(x, 0.8 + 0.0975 * 5.0, z)), mat))
        points.append({'pos': [x, 1.0, z], 'color': '#ffcf7a', 'intensity': 1.8, 'range': 6.0, 'flicker': 0.15})
    reeds_tr = ring_instances(rng, 70, 2.9, 3.25, 0.5, 0.9)
    reeds_tr['translation'] = [(x, -0.3, z) for x, y, z in reeds_tr['translation']]
    far_reeds = ring_instances(rng, 160, 31, 34, 0.9, 1.6)
    far_reeds['translation'] = [(x, -0.3, z) for x, y, z in far_reeds['translation']]
    for key in ('translation', 'rotation', 'scale'):
        reeds_tr[key] = list(reeds_tr[key]) + list(far_reeds[key])
    reed = Part.merge([Part([(-0.25, 0, 0), (0.25, 0, 0), (0.25, 0.9, 0), (-0.25, 0.9, 0)], [(0, 0.4, 1)] * 4, [(0, 1), (1, 1), (1, 0), (0, 0)], [0, 1, 2, 0, 2, 3]).xf(RY(a)) for a in (0, 1.05, 2.1)])
    forest = ring_instances(rng, 120, 38, 52, 3.0, 7.0, y_fn=lambda x, z: -0.3 + 0.8)
    rocks = []
    for k in range(4):
        a = rng.uniform(0, 6.28); r = rng.uniform(2.6, 3.0)
        rock = displace(sphere(0.35, 12, 8, squash=0.6), lambda p: 0.06 * math.sin(p[0] * 9) * math.cos(p[2] * 8))
        rock.col = np.array([(0.95, 0.97, 1.0, 1) if n[1] > 0.4 else (0.25, 0.27, 0.3, 1) for n in rock.nrm], np.float32)
        rocks.append(rock.xf(T(r * math.cos(a), -0.2, r * math.sin(a))))
    nodes = [
        Node('island', [(isl, snow_mat()), (Part.merge(rocks), Material('rock', (1, 1, 1, 1), rough=0.85))], extras={'role': 'ground'}),
        Node('ice', [(ice, Material('lake_ice', (0.72, 0.86, 0.96, 1), metal=0.15, rough=0.08, tex=tx.jpg(tx.ice(512)), tex_mime='image/jpeg', extras={'mirror': 0.6}))]),
        Node('shore', [(shore, snow_mat('snow_shore', (226, 236, 248), seed=12))]),
        Node('mountains', [(mountain_part, Material('mountains', (0.8, 0.85, 0.95, 1), rough=0.9, tex=tx.jpg(tx.mountain_tex()), tex_mime='image/jpeg', double=True, extras={'distant': True}))]),
        Node('dock', [(Part.merge(planks + posts + dock_lamps), Material('dock_wood', (0.36, 0.26, 0.18, 1), rough=0.85, tex=tx.jpg(tx.planks(256, (110, 80, 56))), tex_mime='image/jpeg'))] + lamp_parts),
        Node('reeds', [(reed, Material('reeds', (1, 1, 1, 1), rough=0.9, tex=tx.png_rgba_small(tx.grass_blades()), alpha='MASK', cutoff=0.4, double=True, extras={'foliage': True}))], instances=reeds_tr),
        Node('forest', [(conifer_lowpoly(), Material('forest', (1, 1, 1, 1), rough=0.9))], instances=forest),
        rig_node({
            'sky': {'kind': 'night', 'moon': [0.3, 0.42, -0.85], 'moonSize': 1.6},
            'sun': {'dir': [0.3, 0.5, -0.81], 'color': '#cfe2ff', 'intensity': 1.0, 'shadow': True},
            'hemi': {'sky': '#35587a', 'ground': '#0c1824', 'intensity': 0.55},
            'fill': {'dir': [-0.3, 0.2, 0.9], 'color': '#8fd3ff', 'intensity': 0.2},
            'points': points,
            'fog': {'color': '#1a3346', 'density': 0.045, 'ground': 0.6},
            'camera': {'target': [0, 1.15, 0], 'distance': 5.6, 'min': 2.4, 'max': 7.4, 'minElev': -3, 'maxElev': 40, 'yaw': 0.9},
            'emitters': {},
            'exposure': 0.95,
        }),
    ]
    return nodes, 'frozen_lake'


def scene_candy_wonderland():
    rng = np.random.default_rng(5)
    vn = value_noise(5)

    def h(x, z, r, a):
        return smoothstep(2.6, 10, r) * 0.4 * (vn(x, z, 0.25) - 0.4) + smoothstep(18, 40, r) * 3.5 * vn(x, z, 0.06)

    ground = polar_ground(44, h, 50, 120, 0.35, color_fn=lambda x, y, z, r: (1.0, 0.9 + 0.05 * math.sin(x * 0.3), 0.96, 1))
    candy = tx.png(tx.stripes(128, (255, 255, 255), (224, 52, 80), 0.5, 4, diagonal=True))
    canes = []
    for k in range(8):
        a = k * 2 * math.pi / 8 + 0.3; r = rng.uniform(7.8, 11.5)
        hgt = rng.uniform(2.2, 3.4)
        x, z = r * math.cos(a), r * math.sin(a)
        path = [(0, 0, 0), (0, hgt * 0.8, 0)] + [(0.35 - 0.35 * math.cos(t), hgt * 0.8 + 0.35 * math.sin(t), 0) for t in np.linspace(0.2, math.pi, 10)] + [(0.7, hgt * 0.8 - 0.25, 0)]
        tb = tube(spline(path, 40), 0.11, 16)
        tb.uv[:, 1] *= hgt * 4
        canes.append(tb.xf(M(T(x, h(x, z, r, a) - 0.1, z), RY(rng.uniform(0, 6.28)))))
    lollis, sticks = [], []
    swirl_cols = ((255, 143, 208), (143, 240, 212), (255, 241, 154), (185, 164, 255))
    for k in range(6):
        a = k * 2 * math.pi / 6 + 0.75; r = rng.uniform(9, 13)
        hgt = rng.uniform(1.8, 2.6)
        x, z = r * math.cos(a), r * math.sin(a)
        yaw = -a + math.pi / 2
        sticks.append(cylinder(0.05, hgt, 10).xf(T(x, h(x, z, r, a) - 0.1, z)))
        d = cylinder(0.7, 0.16, 40).xf(M(T(x, h(x, z, r, a) + hgt, z), RY(yaw), RX(math.pi / 2), T(0, -0.08, 0)))
        lollis.append(d)
    gum_tr, gum_rot, gum_sc, gum_col = [], [], [], []
    for k in range(18):
        a = rng.uniform(0, 6.28); r = rng.uniform(3.2, 6.5)
        x, z = r * math.cos(a), r * math.sin(a)
        s = rng.uniform(0.7, 1.4)
        gum_tr.append((x, h(x, z, r, a) - 0.02, z)); gum_rot.append(quat_y(rng.uniform(0, 6))); gum_sc.append((s, s, s))
        c = rng.choice(['#ff8fd0', '#8ff0d4', '#fff19a', '#b9a4ff', '#ff9a8a'])
        gum_col.append(lin(c))
    gumdrop = lathe([(0.0, 0.0), (0.24, 0.0), (0.25, 0.04), (0.22, 0.16), (0.14, 0.26), (0.0, 0.3)], 22)
    gumdrop = displace(gumdrop, lambda p: 0.006 * math.sin(p[0] * 120) * math.cos(p[2] * 110))
    mint_tr, mint_rot = [], []
    for k in range(10):
        a = rng.uniform(0, 6.28); r = rng.uniform(3.0, 6.0)
        x, z = r * math.cos(a), r * math.sin(a)
        mint_tr.append((x, h(x, z, r, a) + 0.02, z)); mint_rot.append(quat_from_matrix(M(RY(rng.uniform(0, 6)), RX(rng.uniform(-0.15, 0.15)))))
    mint = cylinder(0.32, 0.06, 32)
    mint.uv = mint.pos[:, [0, 2]] / 0.64 + 0.5
    # Zencefilli kurabiye ev
    gx, gz = -6.0, -12.5
    gm = M(T(gx, h(gx, gz, math.hypot(gx, gz), 0), gz), RY(0.45))
    ginger = [box(3.2, 2.4, 2.8, 0.6).xf(M(gm, T(0, 1.2, 0))), extrude([(-1.6, 0), (1.6, 0), (0, 1.5)], 2.75).xf(M(gm, T(0, 2.4, 0)))]
    roof_l = math.hypot(1.6, 1.5) + 0.3
    slope = math.atan2(1.5, 1.6)
    icing = []
    roofs = []
    for sgn in (-1, 1):
        m2 = M(gm, T(0, 3.9, 0), RZ(-sgn * slope), T(sgn * roof_l / 2, 0, 0))
        roofs.append(box(roof_l, 0.14, 3.4, 0.8).xf(m2))
        icing.append(tube([(m2 @ np.array([x, 0.08, 1.7, 1.0]))[:3] for x in np.linspace(-roof_l / 2, roof_l / 2, 10)], 0.07, 8))
        icing.append(tube([(m2 @ np.array([x, 0.08, -1.7, 1.0]))[:3] for x in np.linspace(-roof_l / 2, roof_l / 2, 10)], 0.07, 8))
    dots = []
    for sgn in (-1, 1):
        for k in range(10):
            m2 = M(gm, T(0, 3.9, 0), RZ(-sgn * slope), T(sgn * roof_l * (0.15 + 0.08 * k), 0.12, rng.uniform(-1.4, 1.4)))
            dots.append(sphere(0.09, 10, 8).xf(m2))
    gwin = [box(0.6, 0.6, 0.05).xf(M(gm, T(x, 1.5, 1.42))) for x in (-0.9, 0.9)]
    gdoor = box(0.8, 1.3, 0.06).xf(M(gm, T(0, 0.65, 1.42)))
    cotton = []
    sticks2 = []
    cot_cols = []
    for k in range(7):
        a = rng.uniform(0, 6.28); r = rng.uniform(13, 18)
        x, z = r * math.cos(a), r * math.sin(a)
        y0 = h(x, z, r, a)
        sticks2.append(cylinder(0.08, 2.2, 8).xf(T(x, y0 - 0.1, z)))
        c = rng.choice([(1.0, 0.72, 0.88, 1), (0.72, 0.86, 1.0, 1), (0.85, 0.75, 1.0, 1)])
        for j in range(5):
            puff = sphere(rng.uniform(0.6, 0.9), 14, 10)
            puff.col = np.tile(np.array(c, np.float32), (len(puff.pos), 1))
            cotton.append(puff.xf(T(x + rng.uniform(-0.5, 0.5), y0 + 2.4 + rng.uniform(-0.3, 0.6), z + rng.uniform(-0.5, 0.5))))
    points = [{'pos': [gx, 1.5, gz + 1.8], 'color': '#ffcf7a', 'intensity': 2.0, 'range': 6.0, 'flicker': 0.1}]
    for k in range(4):
        a = k * math.pi / 2 + 0.6
        points.append({'pos': [6.0 * math.cos(a), 1.6, 6.0 * math.sin(a)], 'color': ['#ff8fd0', '#8ff0d4', '#fff19a', '#b9a4ff'][k], 'intensity': 1.4, 'range': 7.0, 'flicker': 0.0})
    nodes = [
        Node('ground', [(ground, snow_mat('sugar_snow', (255, 232, 246), seed=13))], extras={'role': 'ground'}),
        Node('canes', [(Part.merge(canes), Material('candy_stripes', (1, 1, 1, 1), rough=0.22, tex=candy))]),
        Node('lollipops', [(Part.merge(lollis), Material('lollipop', (1, 1, 1, 1), rough=0.12, tex=tx.jpg(tx.swirl(256, swirl_cols, 1, 1.6)), tex_mime='image/jpeg')),
                           (Part.merge(sticks + sticks2), Material('sticks', (0.96, 0.94, 0.9, 1), rough=0.5))]),
        Node('gumdrops', [(gumdrop, Material('gumdrop', (1, 1, 1, 1), rough=0.35, metal=0.0, extras={'instanceColor': 'base', 'sugar': True}))], instances={'translation': gum_tr, 'rotation': gum_rot, 'scale': gum_sc, 'color': gum_col}),
        Node('mints', [(mint, Material('peppermint', (1, 1, 1, 1), rough=0.15, tex=tx.jpg(tx.swirl(256)), tex_mime='image/jpeg'))], instances={'translation': mint_tr, 'rotation': mint_rot}),
        Node('gingerbread', [(Part.merge(ginger), Material('gingerbread', (1, 1, 1, 1), rough=0.8, tex=tx.jpg(tx.gingerbread()), tex_mime='image/jpeg')),
                             (Part.merge(roofs), Material('ginger_roof', (0.55, 0.3, 0.16, 1), rough=0.7)),
                             (Part.merge(icing), Material('icing', (1, 1, 1, 1), rough=0.6)),
                             (Part.merge(dots), Material('candy_dots', (0.95, 0.35, 0.55, 1), rough=0.25)),
                             (Part.merge(gwin), Material('ginger_windows', (1.0, 0.8, 0.5, 1), emissive=(1.0, 0.7, 0.35), emissive_strength=2.5)),
                             (gdoor, Material('ginger_door', (0.95, 0.4, 0.55, 1), rough=0.5))]),
        Node('cotton', [(Part.merge(cotton), Material('cotton_candy', (1, 1, 1, 1), rough=1.0, extras={'sheen': 0.6}))]),
        rig_node({
            'sky': {'kind': 'pastel', 'moon': [-0.4, 0.5, -0.75]},
            'sun': {'dir': [-0.4, 0.62, -0.68], 'color': '#ffd6f0', 'intensity': 0.75, 'shadow': True},
            'hemi': {'sky': '#6a3a7a', 'ground': '#3a1a3f', 'intensity': 0.65},
            'fill': {'dir': [0.3, 0.3, 0.9], 'color': '#8ff0d4', 'intensity': 0.25},
            'points': points,
            'fog': {'color': '#2b0f35', 'density': 0.025},
            'camera': {'target': [0, 1.15, 0], 'distance': 5.4, 'min': 2.4, 'max': 7.2, 'minElev': -4, 'maxElev': 40, 'yaw': -0.5},
            'emitters': {},
            'exposure': 1.1,
        }),
    ]
    return nodes, 'candy_wonderland'


def birch_geo(seed):
    rnd = random.Random(seed)
    trunk = tube([(0, 0, 0), (0.05, 2.0, 0.02), (-0.04, 4.0, -0.03), (0.02, 5.6, 0.0)], 0.12, 10, radius_fn=lambda t: 0.13 * (1 - t) + 0.02)
    trunk.uv[:, 1] *= 6
    branches = []
    for k in range(7):
        y = rnd.uniform(2.2, 5.0); a = rnd.uniform(0, 6.28); L = rnd.uniform(0.8, 1.6) * (1.2 - y / 6)
        pts = [(0, y, 0), (math.cos(a) * L * 0.5, y + L * 0.35, math.sin(a) * L * 0.5), (math.cos(a) * L, y + L * 0.8, math.sin(a) * L)]
        branches.append(tube(spline(pts, 8), 0.03, 6, radius_fn=lambda t: 0.035 * (1 - t) + 0.006))
    return Part.merge([trunk] + branches)


def scene_golden_sunset():
    rng = np.random.default_rng(6)
    vn = value_noise(6)

    def h(x, z, r, a):
        return smoothstep(2.6, 14, r) * 1.2 * (vn(x, z, 0.08) - 0.35) + smoothstep(20, 45, r) * 6.0 * vn(x, z, 0.035)

    ground = polar_ground(60, h, 56, 120, 0.3, color_fn=lambda x, y, z, r: (1.0, 0.97 + 0.03 * min(1, y), 0.95, 1))
    hfn = lambda x, z: h(x, z, math.hypot(x, z), 0)
    birch = ring_instances(rng, 30, 8.5, 20, 0.8, 1.3, avoid=lambda x, z: x < -4 and abs(z) < 6, y_fn=hfn)
    bench = []
    bx, bz, by = 7.6, 3.8, None
    by = hfn(bx, bz)
    bm = M(T(bx, by, bz), RY(-math.atan2(bz, bx) - math.pi / 2))
    for k in range(4):
        bench.append(box(1.6, 0.04, 0.12).xf(M(bm, T(0, 0.45, -0.18 + k * 0.13))))
    for k in range(3):
        bench.append(box(1.6, 0.1, 0.03).xf(M(bm, T(0, 0.62 + k * 0.13, -0.28))))
    for sx in (-0.7, 0.7):
        bench.append(box(0.06, 0.45, 0.5).xf(M(bm, T(sx, 0.225, 0))))
        bench.append(box(0.06, 0.5, 0.06).xf(M(bm, T(sx, 0.7, -0.28))))
    bench_snow = superellipsoid(0.8, 0.03, 0.26, 0.3, 14, 6).xf(M(bm, T(0, 0.49, 0.01)))
    fence = []
    for k in range(34):
        a = math.pi * 1.15 + k * 0.045
        r = 11.5
        x, z = r * math.cos(a), r * math.sin(a)
        fence.append(box(0.1, 1.1, 0.1).xf(M(T(x, hfn(x, z) + 0.45, z), RY(-a))))
    for yy in (0.5, 0.95):
        pts = [(11.5 * math.cos(math.pi * 1.15 + t * 0.045 * 33), hfn(11.5 * math.cos(math.pi * 1.15 + t * 0.045 * 33), 11.5 * math.sin(math.pi * 1.15 + t * 0.045 * 33)) + yy, 11.5 * math.sin(math.pi * 1.15 + t * 0.045 * 33)) for t in np.linspace(0, 1, 40)]
        fence.append(tube(pts, 0.035, 6))
    parts, sm = gable_house(3.2, 3.0, 2.6, 1.5, (0.55, 0.36, 0.24), 99)
    cx, cz = -24.0, -18.0
    cm = M(T(cx, hfn(cx, cz) - 0.1, cz), RY(0.9))
    far_cabin = {k: [p.xf(cm) for p in v] for k, v in parts.items()}
    smoke = [list((cm @ np.array([*sm, 1.0]))[:3])]
    sun_dir = [-0.82, 0.14, -0.55]
    nodes = [
        Node('ground', [(ground, snow_mat('sunset_snow', (250, 238, 226), seed=14))], extras={'role': 'ground'}),
        Node('birches', [(birch_geo(3), Material('birch', (1, 1, 1, 1), rough=0.8, tex=tx.jpg(tx.birch_bark()), tex_mime='image/jpeg'))], instances=birch),
        Node('bench', [(Part.merge(bench), Material('bench_wood', (0.4, 0.26, 0.15, 1), rough=0.7)), (bench_snow, Material('bench_snow', (0.97, 0.97, 0.98, 1), rough=0.8))]),
        Node('fence', [(Part.merge(fence), Material('fence_old', (0.36, 0.27, 0.2, 1), rough=0.9))]),
        Node('far_cabin', [
            (Part.merge(far_cabin['walls']), Material('cabin_walls', (0.55, 0.36, 0.24, 1), rough=0.9)),
            (Part.merge(far_cabin['timber'] + far_cabin['door'] + far_cabin['brick']), Material('cabin_dark', (0.2, 0.12, 0.08, 1), rough=0.9)),
            (Part.merge(far_cabin['roof']), Material('cabin_roof', (0.3, 0.16, 0.12, 1), rough=0.9)),
            (Part.merge(far_cabin['snow']), Material('cabin_snow', (0.97, 0.96, 0.95, 1), rough=0.8)),
            (Part.merge(far_cabin['windows']), Material('cabin_windows', (1.0, 0.8, 0.5, 1), emissive=(1.0, 0.72, 0.4), emissive_strength=3.0))]),
        rig_node({
            'sky': {'kind': 'sunset', 'sun': sun_dir},
            'sun': {'dir': sun_dir, 'color': '#ffc27a', 'intensity': 2.4, 'shadow': True},
            'hemi': {'sky': '#c98a5a', 'ground': '#3a1a10', 'intensity': 0.55},
            'fill': {'dir': [0.7, 0.3, 0.6], 'color': '#7a8cc8', 'intensity': 0.3},
            'points': [],
            'fog': {'color': '#7a3a1c', 'density': 0.02},
            'camera': {'target': [0, 1.15, 0], 'distance': 5.6, 'min': 2.4, 'max': 7.4, 'minElev': -4, 'maxElev': 40, 'yaw': 2.4},
            'emitters': {'smoke': smoke},
            'exposure': 1.15,
        }),
    ]
    return nodes, 'golden_sunset'


SCENES = [scene_aurora, scene_winter_village, scene_cozy_cabin, scene_frozen_lake, scene_candy_wonderland, scene_golden_sunset]
