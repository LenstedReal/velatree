"""Vela Glow Tree varlık fabrikası: tüm GLB modellerini, sahne ortam haritalarını ve
istemcinin içe aktardığı varlık manifestosunu üretir.

Çalıştır:  python3 assets/tools/generate.py   (yalnızca numpy + Pillow gerekir)
Çıktı:     client/public/assets/models/**.glb, client/public/assets/env/*.jpg,
           shared/asset-manifest.json (sürüm özetleriyle; önbellek kırıcı ?v= için)"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import glb  # noqa: E402
import models_items as mi  # noqa: E402
import models_scene as ms  # noqa: E402
import models_tree as mt  # noqa: E402
import textures as tx  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(ROOT, 'client', 'public', 'assets')
MANIFEST = os.path.join(ROOT, 'shared', 'asset-manifest.json')

SCENE_ENV = {
    'aurora': (['#020617', '#0b1d3a', '#0f3a46'], '#5cf2b0', ['#7ff5d0', '#55e7ff', '#a78bfa', '#f2f7ff'], 'aurora'),
    'winter_village': (['#05070f', '#141a2e', '#2b2238'], '#ffb86b', ['#ffcf7a', '#ff9b54', '#ffe7b8', '#ff6b6b'], 'village'),
    'cozy_cabin': (['#2a1a10', '#4a2c18', '#3a2214'], '#ff9a4d', ['#ffb347', '#ff7a45', '#ffd9a0', '#e0475e'], 'cabin'),
    'frozen_lake': (['#03070d', '#0c1b2b', '#1a3346'], '#9bd8ff', ['#cfe9ff', '#8fd3ff', '#ffffff', '#b7c7ff'], 'lake'),
    'candy_wonderland': (['#12061a', '#2b0f35', '#4a1a4f'], '#ff8fd0', ['#ff8fd0', '#8ff0d4', '#fff19a', '#b9a4ff'], 'candy'),
    'golden_sunset': (['#120806', '#3a1a10', '#7a3a1c'], '#ffc861', ['#ffd36b', '#ffb04d', '#ffe9b0', '#ff8a5c'], 'golden_sunset'),
}


def sha8(path):
    return hashlib.sha256(open(path, 'rb').read()).hexdigest()[:10]


def write(folder, item_id, nodes, extras=None):
    os.makedirs(os.path.join(OUT, 'models', folder), exist_ok=True)
    path = os.path.join(OUT, 'models', folder, f'{item_id}.glb')
    stats = glb.write_glb(path, nodes, extras)
    rel = f'models/{folder}/{item_id}.glb'
    return item_id, {'url': rel, 'v': sha8(path), 'bytes': stats['bytes'], 'tris': stats['tris']}


def as_nodes(item_id, value):
    return value if isinstance(value[0], glb.Node) else [glb.Node(item_id, value)]


def main():
    t0 = time.time()
    manifest = {'generator': 'velatree-asset-forge 1.0', 'models': {}, 'env': {}}
    for spec in mt.TREE_SPECS:
        nodes, extras = mt.build_tree(spec)
        k, v = write('trees', spec['id'], nodes, extras)
        manifest['models'][k] = v
    groups = [('ornaments', mi.ornament_models()), ('toppers', mi.topper_models()), ('gifts', mi.gift_models()), ('extras', mi.extras_models())]
    for folder, models in groups:
        for item_id, value in models.items():
            k, v = write(folder, item_id, as_nodes(item_id, value))
            manifest['models'][k] = v
    k, v = write('character', 'piril', mi.piril())
    manifest['models'][k] = v
    for fn in ms.SCENES:
        nodes, sid = fn()
        k, v = write('scenes', sid, nodes)
        manifest['models'][k] = v
    os.makedirs(os.path.join(OUT, 'env'), exist_ok=True)
    for sid, (sky, glow, lights, kind) in SCENE_ENV.items():
        path = os.path.join(OUT, 'env', f'{sid}.jpg')
        with open(path, 'wb') as f:
            f.write(tx.jpg(tx.env_map(sky, glow, lights, kind), 88))
        manifest['env'][sid] = {'url': f'env/{sid}.jpg', 'v': sha8(path)}
    total = sum(m['bytes'] for m in manifest['models'].values())
    manifest['totalBytes'] = total
    with open(MANIFEST, 'w') as f:
        json.dump(manifest, f, indent=1, sort_keys=True)
        f.write('\n')
    print(f"✓ {len(manifest['models'])} model + {len(manifest['env'])} ortam haritası · {total / 1048576:.1f} MB · {time.time() - t0:.1f} sn")


if __name__ == '__main__':
    main()
