"""Bağımsız GLB okuyucu + yazılım rasterleştirici (yalnızca geliştirme önizlemesi ve doğrulama).

Kullanım: python3 preview.py model.glb out.png [--yaw 30] [--pitch 12] [--size 420]"""
from __future__ import annotations

import io
import json
import math
import struct
import sys

import numpy as np
from PIL import Image

COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read_glb(path):
    data = open(path, 'rb').read()
    magic, ver, total = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF' and ver == 2 and total == len(data), 'GLB başlığı bozuk'
    jlen, jtype = struct.unpack_from('<I4s', data, 12)
    assert jtype == b'JSON'
    gltf = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    blen, btype = struct.unpack_from('<I4s', data, off)
    assert btype == b'BIN\0'
    binary = data[off + 8: off + 8 + blen]
    return gltf, binary


def accessor(gltf, binary, i):
    a = gltf['accessors'][i]
    v = gltf['bufferViews'][a['bufferView']]
    dt = COMP[a['componentType']]; n = NCOMP[a['type']]
    start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    arr = np.frombuffer(binary, dt, count=a['count'] * n, offset=start)
    if a.get('normalized') and dt == np.uint8:
        arr = arr.astype(np.float32) / 255
    return arr.reshape(a['count'], n) if n > 1 else arr


def trs_matrix(node):
    if 'matrix' in node:
        return np.array(node['matrix'], float).reshape(4, 4).T
    t = node.get('translation', [0, 0, 0]); r = node.get('rotation', [0, 0, 0, 1]); s = node.get('scale', [1, 1, 1])
    return compose(t, r, s)


def compose(t, r, s):
    x, y, z, w = r
    R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    m = np.eye(4); m[:3, :3] = R * np.asarray(s, float); m[:3, 3] = t
    return m


def load_scene(path):
    gltf, binary = read_glb(path)
    images = []
    for img in gltf.get('images', []):
        v = gltf['bufferViews'][img['bufferView']]
        raw = binary[v.get('byteOffset', 0): v.get('byteOffset', 0) + v['byteLength']]
        images.append(np.asarray(Image.open(io.BytesIO(raw)).convert('RGBA'), np.float32) / 255)
    tris = []

    def visit(ni, parent):
        node = gltf['nodes'][ni]
        m = parent @ trs_matrix(node)
        if 'mesh' in node and not (node.get('extras', {}).get('role') == 'hull'):
            inst = node.get('extensions', {}).get('EXT_mesh_gpu_instancing')
            mats = [m]
            if inst:
                at = inst['attributes']
                tr = accessor(gltf, binary, at['TRANSLATION'])
                ro = accessor(gltf, binary, at['ROTATION']) if 'ROTATION' in at else np.tile([0, 0, 0, 1], (len(tr), 1))
                sc = accessor(gltf, binary, at['SCALE']) if 'SCALE' in at else np.ones((len(tr), 3))
                mats = [m @ compose(tr[i], ro[i], sc[i]) for i in range(len(tr))]
            for prim in gltf['meshes'][node['mesh']]['primitives']:
                mat = gltf['materials'][prim['material']]
                if mat.get('extras', {}).get('hidden'):
                    continue
                pos = accessor(gltf, binary, prim['attributes']['POSITION']).astype(float)
                nrm = accessor(gltf, binary, prim['attributes']['NORMAL']).astype(float)
                uv = accessor(gltf, binary, prim['attributes']['TEXCOORD_0']).astype(float)
                col = accessor(gltf, binary, prim['attributes']['COLOR_0']).astype(float) if 'COLOR_0' in prim['attributes'] else None
                idx = accessor(gltf, binary, prim['indices']).astype(np.int64).reshape(-1, 3)
                assert idx.max() < len(pos), 'indeks taşması'
                pbr = mat['pbrMetallicRoughness']
                tex = images[gltf['textures'][pbr['baseColorTexture']['index']]['source']] if 'baseColorTexture' in pbr else None
                for mm in mats:
                    p = np.c_[pos, np.ones(len(pos))] @ mm.T
                    n = nrm @ np.linalg.inv(mm[:3, :3])
                    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
                    tris.append(dict(p=p[:, :3], n=n, uv=uv, col=col, idx=idx, base=np.array(pbr.get('baseColorFactor', [1, 1, 1, 1])), tex=tex,
                                     mask=mat.get('alphaMode') == 'MASK', blend=mat.get('alphaMode') == 'BLEND', cutoff=mat.get('alphaCutoff', 0.5),
                                     emissive=np.array(mat.get('emissiveFactor', [0, 0, 0])), metal=pbr.get('metallicFactor', 1)))
        for c in node.get('children', []):
            visit(c, m)

    for ni in gltf['scenes'][gltf.get('scene', 0)]['nodes']:
        visit(ni, np.eye(4))
    return gltf, tris


def render(path, out, yaw=30.0, pitch=12.0, size=420, fit=None, bg=(14, 18, 30), eye=None, target=None, fov=44.0, extra=None):
    gltf, meshes = load_scene(path)
    for extra_path in (extra or []):
        meshes += load_scene(extra_path)[1]
    allp = np.concatenate([m['p'] for m in meshes])
    lo, hi = allp.min(0), allp.max(0)
    center = (lo + hi) / 2
    radius = fit or np.linalg.norm(hi - lo) / 2
    yaw, pitch = math.radians(yaw), math.radians(pitch)
    eye_dir = np.array([math.sin(yaw) * math.cos(pitch), math.sin(pitch), math.cos(yaw) * math.cos(pitch)])
    dist = radius * 2.6
    eye = center + eye_dir * dist if eye is None else np.asarray(eye, float)
    center = center if target is None else np.asarray(target, float)
    fwd = (center - eye); fwd /= np.linalg.norm(fwd)
    right = np.cross(fwd, [0, 1, 0]); right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    f = 1 / math.tan(math.radians(fov / 2))
    W = Hh = size
    color = np.zeros((Hh, W, 3)); color[:] = np.array(bg) / 255
    depth = np.full((Hh, W), np.inf)
    light = np.array([0.4, 0.8, 0.5]); light /= np.linalg.norm(light)
    for m in meshes:
        rel = m['p'] - eye
        cx, cy, cz = rel @ right, rel @ up, rel @ fwd
        sx = (cx / cz * f * 0.5 + 0.5) * W
        sy = (0.5 - cy / cz * f * 0.5) * Hh
        for tri in m['idx']:
            zs = cz[tri]
            if (zs <= 0.01).any():
                continue
            xs, ys = sx[tri], sy[tri]
            x0, x1 = max(int(xs.min()), 0), min(int(xs.max()) + 1, W - 1)
            y0, y1 = max(int(ys.min()), 0), min(int(ys.max()) + 1, Hh - 1)
            if x0 > x1 or y0 > y1:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            d = (ys[1] - ys[2]) * (xs[0] - xs[2]) + (xs[2] - xs[1]) * (ys[0] - ys[2])
            if abs(d) < 1e-9:
                continue
            w0 = ((ys[1] - ys[2]) * (gx - xs[2]) + (xs[2] - xs[1]) * (gy - ys[2])) / d
            w1 = ((ys[2] - ys[0]) * (gx - xs[2]) + (xs[0] - xs[2]) * (gy - ys[2])) / d
            w2 = 1 - w0 - w1
            inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
            if not inside.any():
                continue
            z = w0 * zs[0] + w1 * zs[1] + w2 * zs[2]
            region = depth[y0:y1 + 1, x0:x1 + 1]
            vis = inside & (z < region)
            if not vis.any():
                continue
            nn = (w0[..., None] * m['n'][tri[0]] + w1[..., None] * m['n'][tri[1]] + w2[..., None] * m['n'][tri[2]])
            nn /= np.maximum(np.linalg.norm(nn, axis=-1, keepdims=True), 1e-9)
            base = np.broadcast_to(m['base'][:3], nn.shape).copy()
            alpha = np.full(z.shape, m['base'][3])
            if m['tex'] is not None:
                uvp = w0[..., None] * m['uv'][tri[0]] + w1[..., None] * m['uv'][tri[1]] + w2[..., None] * m['uv'][tri[2]]
                th, tw = m['tex'].shape[:2]
                tu = (np.mod(uvp[..., 0], 1) * (tw - 1)).astype(int); tv = (np.mod(uvp[..., 1], 1) * (th - 1)).astype(int)
                texel = m['tex'][tv, tu]
                base = base * texel[..., :3] ** 2.2  # sRGB doku → doğrusal
                alpha = alpha * texel[..., 3]
            if m['col'] is not None:
                cc = w0[..., None] * m['col'][tri[0]] + w1[..., None] * m['col'][tri[1]] + w2[..., None] * m['col'][tri[2]]
                base = base * cc[..., :3]
            if m['mask']:
                vis &= alpha >= m['cutoff']
            lam = np.abs(nn @ light) * 0.75 + 0.3
            shade = base * lam[..., None] + m['emissive'] * 0.8
            shade = np.clip(shade, 0, None) ** (1 / 2.2)  # doğrusal → sRGB
            if m['blend']:
                a = alpha[..., None]
                region_c = color[y0:y1 + 1, x0:x1 + 1]
                region_c[vis] = (shade * a + region_c * (1 - a))[vis]
                continue
            depth[y0:y1 + 1, x0:x1 + 1][vis] = z[vis]
            color[y0:y1 + 1, x0:x1 + 1][vis] = shade[vis]
    Image.fromarray((np.clip(color, 0, 1) * 255).astype(np.uint8)).save(out)


if __name__ == '__main__':
    args = sys.argv[1:]
    opts = {'yaw': 30.0, 'pitch': 12.0, 'size': 420}
    pos = []
    i = 0
    while i < len(args):
        if args[i].startswith('--'):
            opts[args[i][2:]] = float(args[i + 1]); i += 2
        else:
            pos.append(args[i]); i += 1
    render(pos[0], pos[1], opts['yaw'], opts['pitch'], int(opts['size']))
