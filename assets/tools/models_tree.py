"""Beş ağaç modeli: dal kartları (alfa maskeli iğne dokusu), iç gövde konisi, kabuk,
ayak, türe özgü ayrıntılar (kar topakları, kozalaklar, kristaller, altın urna),
yerleştirme kabuğu (placement_hull) ve tepe soketi (socket_top).

Ortak siluet sunucudaki autoPlace() ile aynıdır: r(y) = 0.95 · (1 − y / 2.45)."""
from __future__ import annotations

import math
import random

import numpy as np

from glb import (Material, Node, Part, RY, S, T, M, cone, cylinder, disc, displace, flatten, lathe, quat_from_matrix,
                 smooth_normals, sphere, superellipsoid, torus, tube)
import textures as tx

H_TIP = 2.42
FOLIAGE_BOTTOM = 0.3


def r_env(y: float) -> float:
    return max(0.0, 0.95 * (1 - y / 2.45))


def card(path, width, up_roll=0.0, normal_fn=None, color_fn=None, uv_flip=False):
    """Tek katmanlı kart şerit: u sap boyunca (0→1), v enine. Çift yüzlü malzemeyle çizilir."""
    P = np.asarray(path, float)
    m = len(P)
    tang = np.gradient(P, axis=0)
    tang /= np.maximum(np.linalg.norm(tang, axis=1, keepdims=True), 1e-12)
    pos, nrm, uv, col, idx = [], [], [], [], []
    for i in range(m):
        t = tang[i]
        side = np.cross(t, [0, 1, 0])
        if np.linalg.norm(side) < 1e-6:
            side = np.cross(t, [1, 0, 0])
        side /= np.linalg.norm(side)
        up = np.cross(side, t)
        c, s = math.cos(up_roll), math.sin(up_roll)
        side, up = side * c + up * s, up * c - side * s
        u = i / (m - 1)
        for k, sgn in enumerate((-1, 1)):
            p = P[i] + side * width / 2 * sgn
            pos.append(p)
            nrm.append(normal_fn(p, up) if normal_fn else up)
            uv.append((u, 1 - k if uv_flip else k))
            col.append(color_fn(u, p) if color_fn else (1, 1, 1, 1))
    for i in range(m - 1):
        a, b = 2 * i, 2 * i + 2
        idx += [a, b, a + 1, a + 1, b, b + 1]
    return Part(pos, nrm, uv, idx, col)


def foliage_normal(p, card_up):
    radial = np.array([p[0], 0.0, p[2]])
    ln = np.linalg.norm(radial)
    radial = radial / ln if ln > 1e-6 else np.array([0.0, 0.0, 1.0])
    cu = card_up if card_up[1] >= 0 else -card_up
    n = radial * 0.85 + np.array([0, 0.55, 0]) + cu * 0.35
    return n / np.linalg.norm(n)


def make_trunk(bark_mat, top=2.3, base_r=0.085, flare=0.13, seed=0):
    rnd = random.Random(seed)
    prof = [(flare, 0.0), (base_r * 1.15, 0.05), (base_r, 0.14)]
    steps = 14
    for i in range(1, steps + 1):
        y = 0.14 + (top - 0.14) * i / steps
        prof.append((max(0.012, base_r * (1 - (y - 0.14) / (top - 0.14)) ** 0.85 + 0.01), y))
    part = lathe(prof, 18)
    part.uv[:, 1] *= 5.0
    part.uv[:, 0] *= 2.0
    phase = [rnd.uniform(0, 6.28) for _ in range(3)]
    part = displace(part, lambda p: 0.006 * math.sin(math.atan2(p[2], p[0]) * 7 + phase[0] + p[1] * 3) * (1 if p[1] < top - 0.3 else 0.3))
    return part


def make_core(style, top=2.26):
    prof = [(0.02, FOLIAGE_BOTTOM + 0.04)] + [(r_env(y) * 0.62, y) for y in np.linspace(FOLIAGE_BOTTOM + 0.06, top, 12)] + [(0.004, top + 0.06)]
    part = lathe(prof, 24, u_rep=4)
    part.uv[:, 1] *= 4
    col = []
    for p in part.pos:
        k = 0.66 + 0.34 * min(1, p[1] / 2.2)
        col.append((k, k, k, 1))
    part.col = np.array(col, np.float32)
    return part


def make_stand(kind):
    if kind == 'iron':
        body = lathe([(0.0, 0.0), (0.2, 0.0), (0.21, 0.02), (0.19, 0.1), (0.16, 0.13), (0.15, 0.13), (0.0, 0.13)], 28)
        legs = []
        for k in range(3):
            a = k * 2 * math.pi / 3 + 0.3
            leg = tube([(math.cos(a) * 0.15, 0.06, math.sin(a) * 0.15), (math.cos(a) * 0.34, 0.03, math.sin(a) * 0.34), (math.cos(a) * 0.4, 0.0, math.sin(a) * 0.4)], 0.016, 8)
            legs.append(leg)
        bolts = [sphere(0.012, 8, 6).xf(T(math.cos(a) * 0.175, 0.09, math.sin(a) * 0.175)) for a in np.linspace(0, 2 * math.pi, 4)[:-1]]
        return Part.merge([body, *legs, *bolts]), Material('stand_iron', (0.06, 0.09, 0.07, 1), metal=0.85, rough=0.42)
    if kind == 'urn':
        prof = [(0.0, 0.0), (0.24, 0.0), (0.25, 0.015), (0.22, 0.035), (0.17, 0.05), (0.16, 0.07), (0.2, 0.09), (0.25, 0.14),
                (0.27, 0.2), (0.265, 0.24), (0.285, 0.255), (0.29, 0.27), (0.27, 0.28), (0.0, 0.28)]
        urn = lathe(prof, 40)
        beads = [sphere(0.012, 10, 6).xf(T(math.cos(a) * 0.285, 0.262, math.sin(a) * 0.285)) for a in np.linspace(0, 2 * math.pi, 37)[:-1]]
        feet = [superellipsoid(0.04, 0.03, 0.04, 0.6, 12, 8).xf(T(math.cos(a) * 0.2, 0.02, math.sin(a) * 0.2)) for a in np.linspace(0, 2 * math.pi, 5)[:-1] + 0.4]
        soil = disc(0.26, 32).xf(T(0, 0.275, 0))
        return Part.merge([urn, *beads, *feet]), Material('stand_gold', (1.0, 0.76, 0.33, 1), metal=1.0, rough=0.24), soil
    if kind == 'ice':
        block = superellipsoid(0.3, 0.09, 0.3, 0.18, 24, 12).xf(T(0, 0.09, 0))
        return flatten(block), Material('stand_ice', (0.72, 0.9, 1.0, 0.82), metal=0.05, rough=0.08, alpha='BLEND', emissive=(0.18, 0.42, 0.55))
    raise ValueError(kind)


def branch_path(base, angle, length, droop, upturn, seg=9):
    ca, sa = math.cos(angle), math.sin(angle)
    pts = []
    for i in range(seg + 1):
        t = i / seg
        x = length * t
        y = 0.12 * x - droop * length * t * t + upturn * length * t ** 5
        pts.append((base[0] + ca * x, base[1] + y, base[2] + sa * x))
    return np.array(pts)


def build_tree(spec: dict):
    rnd = random.Random(spec['seed'])
    style = spec['style']
    spray = tx.dilate_rgba(tx.needle_spray(style, 512, spec['seed']))
    spray_bytes = tx.png_rgba_small(spray)
    emissive_bytes = None
    if spec.get('emissive'):
        e = spec['emissive']
        arr = np.asarray(spray, np.float32) / 255
        if e == 'all':
            glow = arr[..., :3] * arr[..., 3:4] * 0.65
        else:  # yalnızca uç rengine yakın pikseller (altın varak)
            tip = np.array(tx.hex2rgb(tx.NEEDLE_STYLES[style]['tip']), np.float32) / 255
            dist = np.linalg.norm(arr[..., :3] - tip, axis=-1)
            glow = (np.clip(1 - dist * 4, 0, 1) * arr[..., 3])[..., None] * tip * 1.2
        emissive_bytes = tx.png(tx.Image.fromarray((np.clip(glow, 0, 1) * 255).astype(np.uint8)))

    needle_mat = Material(f"needles_{spec['id']}", (1, 1, 1, 1), metal=0.0, rough=0.78, tex=spray_bytes, alpha='MASK', cutoff=0.42,
                          double=True, emissive=(1, 1, 1) if emissive_bytes else (0, 0, 0), emissive_tex=emissive_bytes,
                          emissive_strength=spec.get('emissive_strength', 1.0), extras={'foliage': True})
    core_mat = Material(f"core_{spec['id']}", (0.82, 0.86, 0.84, 1), rough=0.9, tex=tx.jpg(tx.core_needles(256, style)), tex_mime='image/jpeg', extras={'foliage': True, 'rigid': True})  # u çevrede 0→4 sarar; salınım dikişte çatlak açardı
    bark_mat = spec.get('bark_mat') or Material('bark', (1, 1, 1, 1), rough=0.92, tex=tx.jpg(tx.bark()), tex_mime='image/jpeg')

    tint = spec.get('tint', (1, 1, 1))
    cards = []
    snow_parts = []
    tip_points = []
    tiers = spec['tiers']
    for k in range(tiers):
        f = k / (tiers - 1)
        y = 0.36 + (2.18 - 0.36) * f ** 0.92
        count = max(4, round(spec['branches'][0] + (spec['branches'][1] - spec['branches'][0]) * f + rnd.uniform(-0.6, 0.6)))
        offset = k * 2.39996
        droop = spec['droop'][0] + (spec['droop'][1] - spec['droop'][0]) * f
        for b in range(count):
            ang = offset + b * 2 * math.pi / count + rnd.uniform(-0.18, 0.18)
            reach = r_env(y - 0.08) * rnd.uniform(0.93, 1.06) + 0.04
            length = max(0.16, reach)
            base = (math.cos(ang) * 0.03, y, math.sin(ang) * 0.03)
            path = branch_path(base, ang, length, droop * rnd.uniform(0.8, 1.2), spec.get('upturn', 0.06), 9)
            tip_points.append((path[-1], ang, length))
            shade = rnd.uniform(0.86, 1.08)
            hue = rnd.uniform(-0.04, 0.04)

            def color_fn(u, p, shade=shade, hue=hue, y=y):
                ao = (0.56 + 0.44 * u ** 0.55) * (0.84 + 0.16 * min(1, y / 2.0)) * shade
                return (min(1, ao * tint[0] * (1 + hue)), min(1, ao * tint[1]), min(1, ao * tint[2] * (1 - hue)), 1)

            w = length * spec['card_width']
            cards.append(card(path, w, rnd.uniform(-0.18, 0.18), foliage_normal, color_fn))
            cards.append(card(path + np.array([0, 0.012, 0]), w * 0.82, 0.62 + rnd.uniform(-0.12, 0.12), foliage_normal, color_fn, uv_flip=True))
            cards.append(card(path - np.array([0, 0.01, 0]), w * 0.82, -0.62 + rnd.uniform(-0.12, 0.12), foliage_normal, color_fn))
            if spec.get('snow'):
                for t in (0.42, 0.7):
                    if rnd.random() < 0.8:
                        i = int(t * (len(path) - 1))
                        p = path[i]
                        sx = length * rnd.uniform(0.05, 0.085)
                        clump = superellipsoid(sx * rnd.uniform(1.3, 1.9), sx * rnd.uniform(0.28, 0.4), sx * rnd.uniform(0.8, 1.1), 0.7, 9, 6)
                        ph = rnd.random() * 10
                        clump = displace(clump, lambda q, s=ph, k=sx: 0.28 * k * (math.sin(q[0] / k * 3.1 + s) * math.cos(q[2] / k * 2.7 + s * 1.3) + 0.5 * math.sin(q[0] / k * 7.3 + q[2] / k * 5.1 + s)))
                        snow_parts.append(clump.xf(M(T(p[0], p[1] + 0.012, p[2]), RY(-ang + rnd.uniform(-0.4, 0.4)))))

    # Tepe sürgünü (lider): dikey çapraz kartlar
    leader = np.array([(0, 2.02 + 0.4 * t, 0) for t in np.linspace(0, 1, 8)])
    for a in (0.0, 1.05, 2.1):
        part = card(leader, 0.2, 0.0, lambda p, n: np.array([0, 1.0, 0]), lambda u, p: (0.7 + 0.3 * u, 0.7 + 0.3 * u, 0.7 + 0.3 * u, 1))
        cards.append(part.xf(RY(a)))
    for a in np.linspace(0, 2 * math.pi, 6)[:-1]:
        path = np.array([(math.cos(a) * 0.12 * t, 2.08 + 0.18 * t + 0.05 * t * t, math.sin(a) * 0.12 * t) for t in np.linspace(0, 1, 6)])
        cards.append(card(path, 0.14, 0.4, foliage_normal, lambda u, p: (0.65 + 0.35 * u,) * 3 + (1,)))

    foliage = Part.merge(cards)
    nodes = []
    trunk = make_trunk(bark_mat, seed=spec['seed'])
    stand = make_stand(spec['stand'])
    tree_prims = [(foliage, needle_mat), (make_core(style), core_mat), (trunk, bark_mat), (stand[0], stand[1])]
    if len(stand) > 2:
        tree_prims.append((stand[2], Material('soil', (0.12, 0.08, 0.05, 1), rough=1.0)))
    if snow_parts:
        snow_mat = Material('snow', (0.86, 0.9, 0.97, 1), rough=0.9, tex=tx.jpg(tx.snow(256)), tex_mime='image/jpeg', extras={'snow': True, 'sheen': 0.35})
        tree_prims.append((Part.merge(snow_parts), snow_mat))
    nodes.append(Node(spec['id'], tree_prims, extras={'role': 'tree'}))

    if spec.get('cones'):
        cone_geo = make_cone_geo(lite=True)
        sel = rnd.sample(tip_points, min(len(tip_points), spec['cones']))
        trs, rots, scs = [], [], []
        for p, ang, length in sel:
            q = p + np.array([-math.cos(ang) * 0.12, -0.035, -math.sin(ang) * 0.12])
            trs.append(q); rots.append(quat_from_matrix(RY(rnd.uniform(0, 6.28)))); s = rnd.uniform(0.75, 1.0); scs.append((s, s, s))
        nodes.append(Node('pine_cones', [(cone_geo, Material('cone_wood', (0.42, 0.27, 0.15, 1), rough=0.85))],
                          instances={'translation': trs, 'rotation': rots, 'scale': scs}))

    if spec.get('crystals'):
        crystal = flatten(lathe([(0.0, -0.05), (0.018, -0.032), (0.018, 0.03), (0.0, 0.06)], 6))
        trs, rots, scs, cols = [], [], [], []
        palette = [(0.55, 0.95, 1.0, 1), (0.72, 0.62, 1.0, 1), (0.6, 1.0, 0.85, 1)]
        for p, ang, length in rnd.sample(tip_points, min(len(tip_points), spec['crystals'])):
            trs.append(p + np.array([0, 0.03, 0]))
            m = M(RY(-ang), np.array([[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], float))
            tilt = rnd.uniform(-0.5, 0.5)
            rot = M(RY(rnd.uniform(0, 6.28)), np.array([[1, 0, 0, 0], [0, math.cos(tilt), -math.sin(tilt), 0], [0, math.sin(tilt), math.cos(tilt), 0], [0, 0, 0, 1]]))
            rots.append(quat_from_matrix(rot)); s = rnd.uniform(0.8, 1.5); scs.append((s, s * rnd.uniform(1.0, 1.6), s)); cols.append(rnd.choice(palette))
        nodes.append(Node('crystals', [(crystal, Material('crystal', (0.85, 0.95, 1.0, 0.5), metal=0.0, rough=0.04, alpha='BLEND', emissive=(0.35, 0.75, 0.95), emissive_strength=1.6, extras={'glass': True}))],
                          instances={'translation': trs, 'rotation': rots, 'scale': scs, 'color': cols}))

    hull_prof = [(0.0, FOLIAGE_BOTTOM - 0.02), (r_env(FOLIAGE_BOTTOM) + 0.02, FOLIAGE_BOTTOM)] + [(r_env(y) + 0.02, y) for y in np.linspace(FOLIAGE_BOTTOM + 0.1, 2.3, 10)] + [(0.0, 2.38)]
    hull = lathe(hull_prof, 24)
    nodes.append(Node('placement_hull', [(hull, Material('hull', (1, 0, 1, 1), extras={'hidden': True}))], extras={'role': 'hull'}))
    nodes.append(Node('socket_top', translation=(0, 2.4, 0), extras={'role': 'socket', 'accepts': 'topper'}))
    return nodes, {'envelope': {'formula': '0.95*(1-y/2.45)', 'bottom': FOLIAGE_BOTTOM, 'tip': H_TIP}}


def make_cone_geo(lite=False):
    """Kozalak: altın açı (phyllotaxis) ile dizilmiş pullar. lite: ağaç üstü için hafif sürüm."""
    parts = [lathe([(0.0, 0.0), (0.012, -0.01), (0.016, -0.04), (0.011, -0.07), (0.0, -0.085)], 10)]
    golden = math.pi * (3 - math.sqrt(5))
    count = 22 if lite else 46
    for i in range(count):
        t = i / count
        y = -0.008 - 0.074 * t
        rad = 0.016 * math.sin(math.pi * (0.15 + 0.85 * t)) + 0.004
        a = i * golden
        scale = superellipsoid(0.012 * (1.25 if lite else 1), 0.0035, 0.009 * (1.25 if lite else 1), 0.5, 6, 4)
        parts.append(scale.xf(M(T(math.cos(a) * rad, y, math.sin(a) * rad), RY(-a), T(0.006, 0, 0), np.array([[1, 0, 0, 0], [0, math.cos(0.5), -math.sin(0.5), 0], [0, math.sin(0.5), math.cos(0.5), 0], [0, 0, 0, 1]]))))
    return Part.merge(parts)


TREE_SPECS = [
    dict(id='tree_nordic_fir', style='fir', seed=11, tiers=16, branches=(10, 5), droop=(0.2, 0.06), card_width=0.82, stand='iron'),
    dict(id='tree_snow_spruce', style='spruce', seed=23, tiers=15, branches=(9, 5), droop=(0.26, 0.1), card_width=0.74, stand='iron', snow=True, tint=(0.95, 1.0, 1.02)),
    dict(id='tree_silver_pine', style='silver', seed=37, tiers=13, branches=(8, 4), droop=(0.14, 0.04), card_width=0.86, stand='iron', cones=16, upturn=0.1),
    dict(id='tree_aurora_crystal', style='aurora', seed=41, tiers=15, branches=(9, 5), droop=(0.16, 0.05), card_width=0.8, stand='ice', emissive='all', emissive_strength=1.4, crystals=46,
         bark_mat=Material('bark_ice', (0.62, 0.8, 0.95, 1), metal=0.1, rough=0.18, emissive=(0.1, 0.3, 0.45))),
    dict(id='tree_golden_heirloom', style='golden', seed=53, tiers=16, branches=(10, 5), droop=(0.2, 0.06), card_width=0.82, stand='urn', emissive='tip', emissive_strength=2.2),
]
