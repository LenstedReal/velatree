"""Bağımlılıksız (numpy) glTF 2.0 / GLB yazıcı ve prosedürel geometri kütüphanesi.

Koordinatlar: Y yukarı, metre. Üçgenler dışarıdan bakınca saat yönü tersine (CCW).
"""
from __future__ import annotations

import io
import json
import math
import struct
from dataclasses import dataclass, field

import numpy as np

# ── Matrisler ─────────────────────────────────────────────────────────

def T(x=0.0, y=0.0, z=0.0):
    m = np.eye(4); m[:3, 3] = (x, y, z); return m

def S(x=1.0, y=None, z=None):
    y = x if y is None else y; z = x if z is None else z
    return np.diag([x, y, z, 1.0])

def RX(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0, 0], [0, c, -s, 0], [0, s, c, 0], [0, 0, 0, 1]], float)

def RY(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s, 0], [0, 1, 0, 0], [-s, 0, c, 0], [0, 0, 0, 1]], float)

def RZ(a):
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0, 0], [s, c, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]], float)

def M(*ms):
    out = np.eye(4)
    for m in ms:
        out = out @ m
    return out

# ── Geometri parçası ──────────────────────────────────────────────────

class Part:
    def __init__(self, pos, nrm, uv, idx, col=None):
        self.pos = np.asarray(pos, np.float32).reshape(-1, 3)
        self.nrm = np.asarray(nrm, np.float32).reshape(-1, 3)
        self.uv = np.zeros((len(self.pos), 2), np.float32) if uv is None else np.asarray(uv, np.float32).reshape(-1, 2)
        self.idx = np.asarray(idx, np.uint32).reshape(-1)
        self.col = None if col is None else np.asarray(col, np.float32).reshape(-1, 4)

    def xf(self, m) -> 'Part':
        m = np.asarray(m, float)
        p = np.c_[self.pos, np.ones(len(self.pos))] @ m.T
        n = self.nrm @ np.linalg.inv(m[:3, :3])
        n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        flip = np.linalg.det(m[:3, :3]) < 0
        idx = self.idx.reshape(-1, 3)[:, ::-1].reshape(-1) if flip else self.idx
        return Part(p[:, :3], n, self.uv, idx, self.col)

    def tint(self, rgba) -> 'Part':
        if callable(rgba):
            col = np.array([rgba(p, n) for p, n in zip(self.pos, self.nrm)], np.float32)
        else:
            col = np.tile(np.asarray(rgba, np.float32), (len(self.pos), 1))
        return Part(self.pos, self.nrm, self.uv, self.idx, col)

    @property
    def tris(self):
        return len(self.idx) // 3

    @staticmethod
    def merge(parts: list['Part']) -> 'Part':
        parts = [p for p in parts if p is not None and len(p.idx)]
        has_col = any(p.col is not None for p in parts)
        pos, nrm, uv, idx, col = [], [], [], [], []
        base = 0
        for p in parts:
            pos.append(p.pos); nrm.append(p.nrm); uv.append(p.uv); idx.append(p.idx + base)
            if has_col:
                col.append(p.col if p.col is not None else np.ones((len(p.pos), 4), np.float32))
            base += len(p.pos)
        return Part(np.concatenate(pos), np.concatenate(nrm), np.concatenate(uv), np.concatenate(idx), np.concatenate(col) if has_col else None)


def smooth_normals(pos, idx, weld=True):
    """Alan ağırlıklı köşe normalleri. weld: aynı konumdaki köşeler (dikiş, kutup) ortak normal alır."""
    pos = np.asarray(pos, np.float64); tri = np.asarray(idx).reshape(-1, 3)
    fn = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
    if weld:
        key = np.round(pos / 1e-5).astype(np.int64)
        _, group = np.unique(key, axis=0, return_inverse=True)
        group = group.reshape(-1)
    else:
        group = np.arange(len(pos))
    acc = np.zeros((group.max() + 1, 3))
    for k in range(3):
        np.add.at(acc, group[tri[:, k]], fn)
    n = acc[group]
    ln = np.linalg.norm(n, axis=1, keepdims=True)
    bad = ln[:, 0] < 1e-14
    if bad.any():
        c = pos.mean(0)
        fallback = pos[bad] - c
        fallback /= np.maximum(np.linalg.norm(fallback, axis=1, keepdims=True), 1e-12)
        fallback[np.linalg.norm(fallback, axis=1) < 0.5] = (0, 1, 0)
        n[bad] = fallback; ln[bad] = 1
    n /= np.maximum(ln, 1e-12)
    return n.astype(np.float32)

# ── İlkel şekiller ────────────────────────────────────────────────────

def lathe(profile, seg=24, u_rep=1.0, angle=2 * math.pi):
    """profile: aşağıdan yukarı (r, y) noktaları. Dönel yüzey + analitik normaller."""
    pr = np.asarray(profile, float)
    n = len(pr)
    t = np.zeros_like(pr)
    t[1:-1] = pr[2:] - pr[:-2]; t[0] = pr[1] - pr[0]; t[-1] = pr[-1] - pr[-2]
    n2 = np.stack([t[:, 1], -t[:, 0]], 1)
    n2 /= np.maximum(np.linalg.norm(n2, axis=1, keepdims=True), 1e-12)
    lengths = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))]
    v = lengths / max(lengths[-1], 1e-9)
    pos, nrm, uv = [], [], []
    for i in range(n):
        for j in range(seg + 1):
            a = angle * j / seg
            c, s = math.cos(a), math.sin(a)
            pos.append((pr[i, 0] * c, pr[i, 1], pr[i, 0] * s))
            nrm.append((n2[i, 0] * c, n2[i, 1], n2[i, 0] * s))
            uv.append((u_rep * j / seg, 1 - v[i]))
    idx = []
    w = seg + 1
    for i in range(n - 1):
        for j in range(seg):
            a, b, c2, d = i * w + j, i * w + j + 1, (i + 1) * w + j, (i + 1) * w + j + 1
            idx += [a, c2, b, b, c2, d]
    return Part(pos, nrm, uv, idx)


def sphere(r=1.0, seg=24, rings=16, squash=1.0):
    prof = [(r * math.sin(math.pi * k / rings), -r * squash * math.cos(math.pi * k / rings)) for k in range(rings + 1)]
    prof[0] = (1e-5, prof[0][1]); prof[-1] = (1e-5, prof[-1][1])
    return lathe(prof, seg)


def disc(r=1.0, seg=24, up=True, inner=0.0):
    pos, nrm, uv, idx = [], [], [], []
    ny = 1.0 if up else -1.0
    if inner <= 0:
        pos.append((0, 0, 0)); nrm.append((0, ny, 0)); uv.append((0.5, 0.5))
        for j in range(seg + 1):
            a = 2 * math.pi * j / seg
            pos.append((r * math.cos(a), 0, r * math.sin(a))); nrm.append((0, ny, 0)); uv.append((0.5 + 0.5 * math.cos(a), 0.5 + 0.5 * math.sin(a)))
        for j in range(seg):
            idx += [0, j + 2, j + 1] if up else [0, j + 1, j + 2]
    else:
        for j in range(seg + 1):
            a = 2 * math.pi * j / seg
            for rr in (inner, r):
                pos.append((rr * math.cos(a), 0, rr * math.sin(a))); nrm.append((0, ny, 0)); uv.append((j / seg, (rr - inner) / (r - inner)))
        for j in range(seg):
            a, b, c, d = 2 * j, 2 * j + 1, 2 * j + 2, 2 * j + 3
            idx += [a, c, b, b, c, d] if up else [a, b, c, b, d, c]
    return Part(pos, nrm, uv, idx)


def cylinder(r=1.0, h=1.0, seg=24, caps=True, r_top=None):
    r_top = r if r_top is None else r_top
    parts = [lathe([(r, 0), (r_top, h)], seg)]
    if caps:
        parts += [disc(r, seg, up=False), disc(r_top, seg, up=True).xf(T(0, h, 0))]
    return Part.merge(parts)


def cone(r=1.0, h=1.0, seg=24, cap=True):
    parts = [lathe([(r, 0), (1e-4, h)], seg)]
    if cap:
        parts.append(disc(r, seg, up=False))
    return Part.merge(parts)


def torus(R=1.0, r=0.2, seg=32, seg_r=12, arc=2 * math.pi):
    pos, nrm, uv, idx = [], [], [], []
    for i in range(seg + 1):
        a = arc * i / seg
        ca, sa = math.cos(a), math.sin(a)
        for j in range(seg_r + 1):
            b = 2 * math.pi * j / seg_r
            cb, sb = math.cos(b), math.sin(b)
            pos.append(((R + r * cb) * ca, r * sb, (R + r * cb) * sa)); nrm.append((cb * ca, sb, cb * sa)); uv.append((i / seg, j / seg_r))
    w = seg_r + 1
    for i in range(seg):
        for j in range(seg_r):
            a, b, c, d = i * w + j, i * w + j + 1, (i + 1) * w + j, (i + 1) * w + j + 1
            idx += [a, b, c, b, d, c]
    return Part(pos, nrm, uv, idx)


def box(w=1.0, h=1.0, d=1.0, uv_scale=1.0):
    hx, hy, hz = w / 2, h / 2, d / 2
    faces = [
        ((1, 0, 0), [(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)], (d, h)),
        ((-1, 0, 0), [(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)], (d, h)),
        ((0, 1, 0), [(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)], (w, d)),
        ((0, -1, 0), [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)], (w, d)),
        ((0, 0, 1), [(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)], (w, h)),
        ((0, 0, -1), [(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)], (w, h)),
    ]
    pos, nrm, uv, idx = [], [], [], []
    for k, (n, vs, (su, sv)) in enumerate(faces):
        for (u, v), p in zip([(0, 0), (1, 0), (1, 1), (0, 1)], vs):
            pos.append(p); nrm.append(n); uv.append((u * su * uv_scale, v * sv * uv_scale))
        b = 4 * k
        idx += [b, b + 1, b + 2, b, b + 2, b + 3]
    return Part(pos, nrm, uv, idx)


def triangulate(poly):
    """Basit çokgen için kulak kırpma (CCW)."""
    pts = [tuple(p) for p in poly]
    area = sum(pts[i][0] * pts[(i + 1) % len(pts)][1] - pts[(i + 1) % len(pts)][0] * pts[i][1] for i in range(len(pts)))
    order = list(range(len(pts))) if area > 0 else list(range(len(pts)))[::-1]
    tris = []

    def inside(p, a, b, c):
        def s(p1, p2, p3):
            return (p1[0] - p3[0]) * (p2[1] - p3[1]) - (p2[0] - p3[0]) * (p1[1] - p3[1])
        d1, d2, d3 = s(p, a, b), s(p, b, c), s(p, c, a)
        return not ((d1 < 0 or d2 < 0 or d3 < 0) and (d1 > 0 or d2 > 0 or d3 > 0))

    guard = 0
    while len(order) > 3 and guard < 10000:
        guard += 1
        n = len(order)
        for i in range(n):
            ia, ib, ic = order[i - 1], order[i], order[(i + 1) % n]
            a, b, c = pts[ia], pts[ib], pts[ic]
            if (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) <= 1e-12:
                continue
            if any(inside(pts[k], a, b, c) for k in order if k not in (ia, ib, ic)):
                continue
            tris.append((ia, ib, ic)); order.pop(i); break
        else:
            break
    if len(order) == 3:
        tris.append(tuple(order))
    return tris


def extrude(poly, depth=0.02, bevel=0.0):
    """2B çokgeni (XY) Z ekseninde kalınlaştırır; isteğe bağlı pah (bevel)."""
    poly = np.asarray(poly, float)
    n = len(poly)
    tris = triangulate(poly)
    pos, nrm, uv, idx = [], [], [], []
    mn, mx = poly.min(0), poly.max(0)
    span = np.maximum(mx - mn, 1e-9)

    def inset(amount):
        out = []
        for i in range(n):
            p0, p1, p2 = poly[i - 1], poly[i], poly[(i + 1) % n]
            e1 = p1 - p0; e2 = p2 - p1
            n1 = np.array([e1[1], -e1[0]]); n2 = np.array([e2[1], -e2[0]])
            n1 /= max(np.linalg.norm(n1), 1e-9); n2 /= max(np.linalg.norm(n2), 1e-9)
            bis = n1 + n2; bis /= max(np.linalg.norm(bis), 1e-9)
            cosh = max(np.dot(bis, n1), 0.35)
            out.append(p1 - bis * amount / cosh)
        return np.array(out)

    area = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    sign = 1 if area > 0 else -1
    face = inset(bevel * sign) if bevel > 0 else poly
    hz = depth / 2
    for zsgn in (1, -1):
        base = len(pos)
        for p in face:
            pos.append((p[0], p[1], zsgn * (hz + (bevel if bevel > 0 else 0)) )); nrm.append((0, 0, zsgn)); uv.append(((p[0] - mn[0]) / span[0], (p[1] - mn[1]) / span[1]))
        for a, b, c in tris:
            idx += [base + a, base + b, base + c] if zsgn > 0 else [base + a, base + c, base + b]
    rings = [(poly, hz), (poly, -hz)]
    if bevel > 0:
        rings = [(face, hz + bevel), (poly, hz), (poly, -hz), (face, -hz - bevel)]
    for k in range(len(rings) - 1):
        (pa, za), (pb, zb) = rings[k], rings[k + 1]
        for i in range(n):
            j = (i + 1) % n
            quad = [(pa[i][0], pa[i][1], za), (pa[j][0], pa[j][1], za), (pb[j][0], pb[j][1], zb), (pb[i][0], pb[i][1], zb)]
            q = np.array(quad)
            order = [0, 2, 1, 0, 3, 2] if sign > 0 else [0, 1, 2, 0, 2, 3]
            fn = np.cross(q[order[1]] - q[order[0]], q[order[2]] - q[order[0]])
            fn /= max(np.linalg.norm(fn), 1e-9)
            base = len(pos)
            for t, p in enumerate(quad):
                pos.append(p); nrm.append(tuple(fn)); uv.append((t % 2, t // 2))
            idx += [base + o for o in order]
    return Part(pos, nrm, uv, idx)


def tube(path, radius=0.01, seg=10, caps=True, radius_fn=None):
    """Bir yol boyunca boru (paralel taşıma çerçeveleri)."""
    P = np.asarray(path, float)
    m = len(P)
    tang = np.gradient(P, axis=0); tang /= np.maximum(np.linalg.norm(tang, axis=1, keepdims=True), 1e-12)
    ref = np.array([0, 1, 0]) if abs(tang[0][1]) < 0.9 else np.array([1, 0, 0])
    nrm0 = np.cross(tang[0], ref); nrm0 /= np.linalg.norm(nrm0)
    frames = [nrm0]
    for i in range(1, m):
        v = frames[-1] - np.dot(frames[-1], tang[i]) * tang[i]
        frames.append(v / max(np.linalg.norm(v), 1e-12))
    lengths = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    pos, nr, uv, idx = [], [], [], []
    for i in range(m):
        nn = frames[i]; bb = np.cross(tang[i], nn)
        rr = radius_fn(i / max(m - 1, 1)) if radius_fn else radius
        for j in range(seg + 1):
            a = 2 * math.pi * j / seg
            d = math.cos(a) * nn + math.sin(a) * bb
            pos.append(P[i] + d * rr); nr.append(d); uv.append((j / seg, lengths[i] / max(lengths[-1], 1e-9)))
    w = seg + 1
    for i in range(m - 1):
        for j in range(seg):
            a, b, c, d = i * w + j, i * w + j + 1, (i + 1) * w + j, (i + 1) * w + j + 1
            idx += [a, b, c, b, d, c]
    part = Part(pos, nr, uv, idx)
    if caps:
        cap_parts = [part]
        for end, sgn in ((0, -1), (m - 1, 1)):
            center = P[end]; base = len(cap_parts[0].pos) if False else None
            ring = [P[end] + (math.cos(2 * math.pi * j / seg) * frames[end] + math.sin(2 * math.pi * j / seg) * np.cross(tang[end], frames[end])) * (radius_fn(end / max(m - 1, 1)) if radius_fn else radius) for j in range(seg)]
            cp = [center] + ring
            ci = []
            for j in range(seg):
                ci += [0, 1 + j, 1 + (j + 1) % seg] if sgn > 0 else [0, 1 + (j + 1) % seg, 1 + j]
            cap_parts.append(Part(cp, [tang[end] * sgn] * (seg + 1), None, ci))
        part = Part.merge(cap_parts)
    return part


def grid(w, d, nx, nz, height=None, uv_scale=1.0):
    xs = np.linspace(-w / 2, w / 2, nx + 1); zs = np.linspace(-d / 2, d / 2, nz + 1)
    X, Z = np.meshgrid(xs, zs)
    Y = np.zeros_like(X) if height is None else np.vectorize(height)(X, Z)
    pos = np.stack([X, Y, Z], -1).reshape(-1, 3)
    uv = np.stack([(X + w / 2) / w * uv_scale, (Z + d / 2) / d * uv_scale], -1).reshape(-1, 2)
    idx = []
    W = nx + 1
    for i in range(nz):
        for j in range(nx):
            a, b, c, d2 = i * W + j, i * W + j + 1, (i + 1) * W + j, (i + 1) * W + j + 1
            idx += [a, c, b, b, c, d2]
    return Part(pos, smooth_normals(pos, idx), uv, idx)

# ── Malzeme ve GLB yazımı ─────────────────────────────────────────────

@dataclass
class Material:
    name: str
    base: tuple = (1, 1, 1, 1)
    metal: float = 0.0
    rough: float = 0.6
    emissive: tuple = (0, 0, 0)
    emissive_strength: float = 1.0
    tex: bytes | None = None
    tex_mime: str = 'image/png'
    emissive_tex: bytes | None = None
    alpha: str | None = None  # 'BLEND' | 'MASK'
    cutoff: float = 0.5
    double: bool = False
    extras: dict = field(default_factory=dict)


@dataclass
class Node:
    name: str
    prims: list = field(default_factory=list)  # [(Part, Material)]
    translation: tuple | None = None
    rotation: tuple | None = None  # quaternion x,y,z,w
    scale: tuple | None = None
    children: list = field(default_factory=list)
    instances: dict | None = None  # {'translation': (N,3), 'rotation': (N,4), 'scale': (N,3), 'color': (N,4)}
    extras: dict = field(default_factory=dict)


def quat_y(a):
    return (0.0, math.sin(a / 2), 0.0, math.cos(a / 2))


def quat_from_matrix(m):
    m = np.asarray(m, float)[:3, :3]
    tr = m[0, 0] + m[1, 1] + m[2, 2]
    if tr > 0:
        s = math.sqrt(tr + 1.0) * 2; w = 0.25 * s
        x = (m[2, 1] - m[1, 2]) / s; y = (m[0, 2] - m[2, 0]) / s; z = (m[1, 0] - m[0, 1]) / s
    elif m[0, 0] > m[1, 1] and m[0, 0] > m[2, 2]:
        s = math.sqrt(1.0 + m[0, 0] - m[1, 1] - m[2, 2]) * 2; w = (m[2, 1] - m[1, 2]) / s
        x = 0.25 * s; y = (m[0, 1] + m[1, 0]) / s; z = (m[0, 2] + m[2, 0]) / s
    elif m[1, 1] > m[2, 2]:
        s = math.sqrt(1.0 + m[1, 1] - m[0, 0] - m[2, 2]) * 2; w = (m[0, 2] - m[2, 0]) / s
        x = (m[0, 1] + m[1, 0]) / s; y = 0.25 * s; z = (m[1, 2] + m[2, 1]) / s
    else:
        s = math.sqrt(1.0 + m[2, 2] - m[0, 0] - m[1, 1]) * 2; w = (m[1, 0] - m[0, 1]) / s
        x = (m[0, 2] + m[2, 0]) / s; y = (m[1, 2] + m[2, 1]) / s; z = 0.25 * s
    q = np.array([x, y, z, w]); return q / np.linalg.norm(q)


def srgb_to_linear(c):
    """Renkler sRGB olarak yazılır; glTF çarpanları doğrusal ister."""
    c = np.asarray(c, np.float64)
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def write_glb(path: str, nodes: list[Node], extras: dict | None = None):
    buf = io.BytesIO()
    views, accessors, meshes, gnodes, materials, textures, images, mat_index, img_index = [], [], [], [], [], [], [], {}, {}

    def add_view(data: bytes, target=None):
        while buf.tell() % 4:
            buf.write(b'\0')
        off = buf.tell(); buf.write(data)
        v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
        if target:
            v['target'] = target
        views.append(v)
        return len(views) - 1

    def add_accessor(arr, kind, comp=5126, target=34962, minmax=False, normalized=False):
        arr = np.ascontiguousarray(arr)
        v = add_view(arr.tobytes(), target)
        a = {'bufferView': v, 'componentType': comp, 'count': int(arr.shape[0]), 'type': kind}
        if normalized:
            a['normalized'] = True
        if minmax:
            a['min'] = [float(x) for x in arr.min(0)]; a['max'] = [float(x) for x in arr.max(0)]
        accessors.append(a)
        return len(accessors) - 1

    def add_image(data: bytes, mime: str):
        mime = 'image/jpeg' if data[:2] == b'\xff\xd8' else 'image/png' if data[:4] == b'\x89PNG' else mime
        key = id(data)
        if key in img_index:
            return img_index[key]
        v = add_view(data)
        images.append({'bufferView': v, 'mimeType': mime})
        textures.append({'source': len(images) - 1, 'sampler': 0})
        img_index[key] = len(textures) - 1
        return img_index[key]

    def add_material(m: Material):
        if m.name in mat_index:
            return mat_index[m.name]
        base = list(srgb_to_linear(m.base[:3])) + [m.base[3]]
        pbr = {'baseColorFactor': [round(float(c), 5) for c in base], 'metallicFactor': float(m.metal), 'roughnessFactor': float(m.rough)}
        if m.tex is not None:
            pbr['baseColorTexture'] = {'index': add_image(m.tex, m.tex_mime)}
        mat = {'name': m.name, 'pbrMetallicRoughness': pbr}
        if any(m.emissive):
            mat['emissiveFactor'] = [round(float(min(1, c)), 5) for c in srgb_to_linear(m.emissive)]
            if m.emissive_strength != 1.0:
                mat['extensions'] = {'KHR_materials_emissive_strength': {'emissiveStrength': float(m.emissive_strength)}}
        if m.emissive_tex is not None:
            mat['emissiveTexture'] = {'index': add_image(m.emissive_tex, 'image/png')}
        if m.alpha:
            mat['alphaMode'] = m.alpha
            if m.alpha == 'MASK':
                mat['alphaCutoff'] = m.cutoff
        if m.double:
            mat['doubleSided'] = True
        if m.extras:
            mat['extras'] = m.extras
        materials.append(mat)
        mat_index[m.name] = len(materials) - 1
        return mat_index[m.name]

    total_tris = 0
    instanced_tris = 0
    has_instancing = False

    def emit(node: Node) -> int:
        nonlocal total_tris, instanced_tris, has_instancing
        gn = {'name': node.name}
        gnodes.append(gn)
        index = len(gnodes) - 1
        if node.translation is not None:
            gn['translation'] = [float(c) for c in node.translation]
        if node.rotation is not None:
            gn['rotation'] = [float(c) for c in node.rotation]
        if node.scale is not None:
            gn['scale'] = [float(c) for c in node.scale]
        if node.extras:
            gn['extras'] = node.extras
        if node.prims:
            prims = []
            groups: dict[str, tuple[list, Material]] = {}
            for part, mat in node.prims:
                groups.setdefault(mat.name, ([], mat))[0].append(part)
            for name, (parts, mat) in groups.items():
                p = Part.merge(parts)
                count = 1 if not node.instances else len(node.instances['translation'])
                total_tris += p.tris * count
                attrs = {
                    'POSITION': add_accessor(p.pos.astype(np.float32), 'VEC3', minmax=True),
                    'NORMAL': add_accessor(p.nrm.astype(np.float32), 'VEC3'),
                    'TEXCOORD_0': add_accessor(p.uv.astype(np.float32), 'VEC2'),
                }
                if p.col is not None:
                    col = np.clip(p.col, 0, 1).copy(); col[:, :3] = srgb_to_linear(col[:, :3])
                    attrs['COLOR_0'] = add_accessor(np.round(col * 255).astype(np.uint8), 'VEC4', comp=5121, normalized=True)
                big = len(p.pos) > 65535
                ind = add_accessor(p.idx.astype(np.uint32 if big else np.uint16), 'SCALAR', comp=5125 if big else 5123, target=34963)
                prims.append({'attributes': attrs, 'indices': ind, 'material': add_material(mat), 'mode': 4})
            meshes.append({'name': node.name, 'primitives': prims})
            gn['mesh'] = len(meshes) - 1
            if node.instances:
                has_instancing = True
                inst = node.instances
                n = len(inst['translation'])
                attrs = {'TRANSLATION': add_accessor(np.asarray(inst['translation'], np.float32).reshape(n, 3), 'VEC3', target=None, minmax=True)}
                if inst.get('rotation') is not None:
                    attrs['ROTATION'] = add_accessor(np.asarray(inst['rotation'], np.float32).reshape(n, 4), 'VEC4', target=None)
                if inst.get('scale') is not None:
                    attrs['SCALE'] = add_accessor(np.asarray(inst['scale'], np.float32).reshape(n, 3), 'VEC3', target=None)
                if inst.get('color') is not None:
                    col = np.clip(np.asarray(inst['color'], np.float32).reshape(n, 4), 0, 1).copy(); col[:, :3] = srgb_to_linear(col[:, :3])
                    attrs['_COLOR'] = add_accessor(np.round(col * 255).astype(np.uint8), 'VEC4', comp=5121, target=None, normalized=True)
                gn['extensions'] = {'EXT_mesh_gpu_instancing': {'attributes': attrs}}
        kids = [emit(c) for c in node.children]
        if kids:
            gn['children'] = kids
        return index

    roots = [emit(n) for n in nodes]

    used = []
    if any('extensions' in m for m in materials):
        used.append('KHR_materials_emissive_strength')
    gltf = {
        'asset': {'version': '2.0', 'generator': 'velatree-asset-forge 1.0', 'copyright': 'Vela Glow Tree — özgün prosedürel model'},
        'scene': 0,
        'scenes': [{'nodes': roots}],
        'nodes': gnodes,
        'meshes': meshes,
        'materials': materials,
        'accessors': accessors,
        'bufferViews': views,
        'buffers': [{'byteLength': 0}],
    }
    if extras:
        gltf['extras'] = extras
    if textures:
        gltf['textures'] = textures; gltf['images'] = images
        gltf['samplers'] = [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}]
    if has_instancing:
        used.append('EXT_mesh_gpu_instancing')
        gltf['extensionsRequired'] = ['EXT_mesh_gpu_instancing']
    if used:
        gltf['extensionsUsed'] = used
    while buf.tell() % 4:
        buf.write(b'\0')
    binary = buf.getvalue()
    gltf['buffers'][0]['byteLength'] = len(binary)
    js = json.dumps(gltf, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + 8 + len(binary)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<I4s', len(js), b'JSON')); f.write(js)
        f.write(struct.pack('<I4s', len(binary), b'BIN\0')); f.write(binary)
    return {'tris': total_tris, 'bytes': total}


# ── Ek şekil yardımcıları ─────────────────────────────────────────────

def flatten(part: Part) -> Part:
    """Köşeleri ayırıp yüz normalleri verir (kesme kristal görünümü)."""
    tri = part.idx.reshape(-1, 3)
    P = part.pos.astype(np.float64)
    area = np.linalg.norm(np.cross(P[tri[:, 1]] - P[tri[:, 0]], P[tri[:, 2]] - P[tri[:, 0]]), axis=1)
    tri = tri[area > 1e-12]
    pos = part.pos[tri].reshape(-1, 3)
    uv = part.uv[tri].reshape(-1, 2)
    p = pos.reshape(-1, 3, 3)
    fn = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12)
    nrm = np.repeat(fn, 3, axis=0)
    col = None if part.col is None else part.col[tri].reshape(-1, 4)
    return Part(pos, nrm, uv, np.arange(len(pos)), col)


def inflate(poly, thickness=0.02, rings=8, center=None):
    """Yıldız-dışbükey 2B şekli (XY) yastık gibi şişirir; iki yüzlü, pürüzsüz normaller."""
    poly = np.asarray(poly, float)
    c = poly.mean(0) if center is None else np.asarray(center, float)
    n = len(poly)
    pos, uv = [], []
    mn, mx = poly.min(0), poly.max(0)
    span = np.maximum(mx - mn, 1e-9)
    for side in (1, -1):
        for k in range(rings + 1):
            s = 1 - k / rings
            z = side * thickness * math.sqrt(max(0.0, 1 - s * s)) if k < rings else side * thickness
            for i in range(n):
                p = c + (poly[i] - c) * s
                pos.append((p[0], p[1], z)); uv.append(((p[0] - mn[0]) / span[0], (p[1] - mn[1]) / span[1]))
    idx = []
    half = (rings + 1) * n
    for side in (0, 1):
        base = side * half
        for k in range(rings):
            for i in range(n):
                j = (i + 1) % n
                a, b, c2, d = base + k * n + i, base + k * n + j, base + (k + 1) * n + i, base + (k + 1) * n + j
                if side == 0:
                    idx += [a, b, d, a, d, c2]
                else:
                    idx += [a, d, b, a, c2, d]
    pos = np.array(pos)
    # Kenar dikişini kaynakla (iki yüzün dış halkası aynı noktalar)
    return Part(pos, smooth_normals(pos, idx), uv, idx)


def superellipsoid(sx, sy, sz, e=0.25, seg=24, rings=16):
    """Yuvarlatılmış kutu (mobilya, minder, kek). e küçüldükçe kutuya yaklaşır."""
    def sgnpow(v, p):
        return np.sign(v) * np.abs(v) ** p
    pos, uv = [], []
    for i in range(rings + 1):
        v = -math.pi / 2 + math.pi * i / rings
        for j in range(seg + 1):
            u = -math.pi + 2 * math.pi * j / seg
            cv, sv, cu, su = math.cos(v), math.sin(v), math.cos(u), math.sin(u)
            x = sx * sgnpow(cv, e) * sgnpow(cu, e)
            y = sy * sgnpow(sv, e)
            z = sz * sgnpow(cv, e) * sgnpow(su, e)
            pos.append((x, y, z)); uv.append((j / seg, i / rings))
    idx = []
    w = seg + 1
    for i in range(rings):
        for j in range(seg):
            a, b, c, d = i * w + j, i * w + j + 1, (i + 1) * w + j, (i + 1) * w + j + 1
            idx += [a, c, b, b, c, d]
    pos = np.array(pos)
    # kutuplarda üst üste binen köşeler: normaller analitik yaklaşımla düzeltilir
    nrm = smooth_normals(pos, idx)
    grad = np.c_[pos[:, 0] / max(sx, 1e-9) ** 2, pos[:, 1] / max(sy, 1e-9) ** 2, pos[:, 2] / max(sz, 1e-9) ** 2]
    grad /= np.maximum(np.linalg.norm(grad, axis=1, keepdims=True), 1e-9)
    bad = np.linalg.norm(nrm, axis=1) < 0.5
    nrm[bad] = grad[bad]
    return Part(pos, nrm, uv, idx)


def ribbon(path, width=0.02, thickness=0.002, up=None, width_fn=None, twist_fn=None):
    """Bir yol boyunca yassı şerit (kurdele, atkı, fiyonk). up: genişlik yönü ipucu."""
    P = np.asarray(path, float)
    m = len(P)
    tang = np.gradient(P, axis=0)
    tang /= np.maximum(np.linalg.norm(tang, axis=1, keepdims=True), 1e-12)
    up = np.array([0, 1, 0], float) if up is None else np.asarray(up, float)
    pos, nrm, uv, idx = [], [], [], []
    lengths = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]
    for i in range(m):
        side = np.cross(tang[i], up)
        if np.linalg.norm(side) < 1e-6:
            side = np.cross(tang[i], [1, 0, 0])
        side /= np.linalg.norm(side)
        normal = np.cross(side, tang[i])
        if twist_fn:
            a = twist_fn(i / max(m - 1, 1))
            side, normal = side * math.cos(a) + normal * math.sin(a), normal * math.cos(a) - side * math.sin(a)
        w = (width_fn(i / max(m - 1, 1)) if width_fn else width) / 2
        t = lengths[i] / max(lengths[-1], 1e-9)
        for sgn_n in (1, -1):
            for sgn_s in (-1, 1):
                pos.append(P[i] + side * w * sgn_s + normal * thickness * 0.5 * sgn_n)
                nrm.append(normal * sgn_n)
                uv.append((t, 0.5 + 0.5 * sgn_s))
    for i in range(m - 1):
        a = i * 4; b = (i + 1) * 4
        idx += [a, a + 1, b, a + 1, b + 1, b]           # üst yüz
        idx += [a + 2, b + 2, a + 3, a + 3, b + 2, b + 3]  # alt yüz
    return Part(pos, nrm, uv, idx)


def twist_extrude(section_fn, length=0.1, steps=24, turns=1.0, radius_fn=None):
    """Kesiti boyunca dönerek incelen biçim (burgu buz sarkıtı). Aşağı (-Y) doğru uzar."""
    sec0 = np.asarray(section_fn(), float)
    k = len(sec0)
    pos, uv = [], []
    for i in range(steps + 1):
        t = i / steps
        a = 2 * math.pi * turns * t
        r = radius_fn(t) if radius_fn else (1 - t)
        ca, sa = math.cos(a), math.sin(a)
        for j in range(k + 1):
            x, z = sec0[j % k]
            pos.append(((x * ca - z * sa) * r, -length * t, (x * sa + z * ca) * r)); uv.append((j / k, t))
    idx = []
    w = k + 1
    for i in range(steps):
        for j in range(k):
            a, b, c, d = i * w + j, i * w + j + 1, (i + 1) * w + j, (i + 1) * w + j + 1
            idx += [a, b, c, b, d, c]
    pos = np.array(pos)
    top = disc(1.0, k, up=True)
    return Part(pos, smooth_normals(pos, idx), uv, idx)


def displace(part: Part, fn) -> Part:
    """Konumları normal boyunca fn(p) kadar iter, normalleri yeniden hesaplar."""
    d = np.array([fn(p) for p in part.pos])[:, None]
    pos = part.pos + part.nrm * d
    return Part(pos, smooth_normals(pos, part.idx), part.uv, part.idx, part.col)


def star_poly(points=5, r_out=1.0, r_in=0.45, rot=math.pi / 2):
    return [(math.cos(rot + math.pi * k / points) * (r_out if k % 2 == 0 else r_in), math.sin(rot + math.pi * k / points) * (r_out if k % 2 == 0 else r_in)) for k in range(points * 2)]


def heart_poly(n=64, size=1.0):
    pts = []
    for i in range(n):
        t = 2 * math.pi * i / n
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((x / 17 * size, y / 17 * size))
    return pts[::-1]


def spline(points, n=48):
    """Catmull-Rom eğrisi."""
    P = np.asarray(points, float)
    P = np.vstack([P[0] * 2 - P[1], P, P[-1] * 2 - P[-2]])
    out = []
    segs = len(P) - 3
    for s in range(segs):
        p0, p1, p2, p3 = P[s], P[s + 1], P[s + 2], P[s + 3]
        for k in range(n // segs + 1):
            t = k / (n // segs + 1)
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-2])
    return np.array(out)
