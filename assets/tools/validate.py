"""Varlık doğrulayıcı: her GLB'yi bağımsız okuyucuyla açar ve yapısal + içerik kurallarını denetler.

Denetimler: GLB başlığı/parçalar, erişimci sınırları, indeks taşması, NaN/Inf, birim normaller,
malzeme/doku referansları, görsellerin çözülebilmesi, katalog kapsamı, roller (hull/socket/rig/
aksesuar), örnekleme eklentisi, dosya/üçgen bütçeleri ve manifesto sürüm özetleri."""
from __future__ import annotations

import hashlib
import io
import json
import os
import re
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from preview import accessor, read_glb  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
ASSETS = os.path.join(ROOT, 'client', 'public', 'assets')
BUDGET = {'trees': (1_600_000, 45_000), 'scenes': (1_600_000, 90_000), 'ornaments': (260_000, 6_000), 'toppers': (300_000, 8_000),
          'gifts': (200_000, 4_000), 'extras': (400_000, 60_000), 'character': (800_000, 20_000)}
errors: list[str] = []


def err(path, msg):
    errors.append(f'{os.path.relpath(path, ROOT)}: {msg}')


def check_glb(path, folder):
    try:
        gltf, binary = read_glb(path)
    except Exception as e:  # noqa: BLE001
        err(path, f'okunamadı: {e}')
        return None
    size = os.path.getsize(path)
    max_bytes, max_tris = BUDGET[folder]
    if size > max_bytes:
        err(path, f'dosya bütçesi aşıldı ({size} > {max_bytes})')
    if gltf['asset'].get('version') != '2.0':
        err(path, 'glTF sürümü 2.0 değil')
    for i, v in enumerate(gltf['bufferViews']):
        if v.get('byteOffset', 0) + v['byteLength'] > len(binary):
            err(path, f'bufferView {i} ikili parçanın dışına taşıyor')
        if v.get('byteOffset', 0) % 4:
            err(path, f'bufferView {i} 4 bayta hizalı değil')
    for i, a in enumerate(gltf['accessors']):
        arr = accessor(gltf, binary, i)
        if arr.dtype.kind == 'f' and not np.isfinite(arr).all():
            err(path, f'erişimci {i} NaN/Inf içeriyor')
        if 'min' in a and arr.dtype.kind == 'f':
            if not np.allclose(np.asarray(a['min']), arr.reshape(a['count'], -1).min(0), atol=1e-4):
                err(path, f'erişimci {i} min değeri yanlış')
    used_ext = set(gltf.get('extensionsUsed', []))
    tris = 0
    roles = {}
    names = []

    def visit(ni):
        nonlocal tris
        node = gltf['nodes'][ni]
        names.append(node.get('name', ''))
        role = node.get('extras', {}).get('role')
        if role:
            roles.setdefault(role, []).append(node)
        inst = node.get('extensions', {}).get('EXT_mesh_gpu_instancing')
        count = 1
        if inst:
            if 'EXT_mesh_gpu_instancing' not in used_ext:
                err(path, 'örnekleme eklentisi extensionsUsed içinde değil')
            at = inst['attributes']
            count = gltf['accessors'][at['TRANSLATION']]['count']
            for key, acc in at.items():
                if gltf['accessors'][acc]['count'] != count:
                    err(path, f'örnekleme özniteliği {key} sayısı tutarsız')
            if 'ROTATION' in at:
                q = accessor(gltf, binary, at['ROTATION'])
                if not np.allclose(np.linalg.norm(q, axis=1), 1, atol=1e-3):
                    err(path, 'örnek dönüşleri birim kuaterniyon değil')
        if 'mesh' in node:
            for prim in gltf['meshes'][node['mesh']]['primitives']:
                attrs = prim['attributes']
                for need in ('POSITION', 'NORMAL', 'TEXCOORD_0'):
                    if need not in attrs:
                        err(path, f'{node.get("name")}: {need} eksik')
                n = gltf['accessors'][attrs['POSITION']]['count']
                for key, acc in attrs.items():
                    if gltf['accessors'][acc]['count'] != n:
                        err(path, f'{node.get("name")}: {key} köşe sayısı tutarsız')
                idx = accessor(gltf, binary, prim['indices'])
                if len(idx) % 3:
                    err(path, f'{node.get("name")}: indeks sayısı 3’ün katı değil')
                if idx.max() >= n:
                    err(path, f'{node.get("name")}: indeks taşması')
                nrm = accessor(gltf, binary, attrs['NORMAL'])
                lens = np.linalg.norm(nrm, axis=1)
                if (np.abs(lens - 1) > 0.02).mean() > 0.001:
                    err(path, f'{node.get("name")}: birim olmayan normaller')
                if prim.get('material') is None or prim['material'] >= len(gltf['materials']):
                    err(path, f'{node.get("name")}: malzeme referansı yok')
                mat = gltf['materials'][prim['material']]
                if not mat.get('extras', {}).get('hidden'):
                    tris += len(idx) // 3 * count
        for c in node.get('children', []):
            visit(c)

    for ni in gltf['scenes'][gltf.get('scene', 0)]['nodes']:
        visit(ni)
    if tris > max_tris:
        err(path, f'üçgen bütçesi aşıldı ({tris} > {max_tris})')
    for i, img in enumerate(gltf.get('images', [])):
        v = gltf['bufferViews'][img['bufferView']]
        raw = binary[v.get('byteOffset', 0): v.get('byteOffset', 0) + v['byteLength']]
        try:
            im = Image.open(io.BytesIO(raw)); im.load()
            w, h = im.size
            if w & (w - 1) or h & (h - 1):
                err(path, f'görsel {i} ikinin kuvveti değil ({w}×{h}); mipmap için gerekli')
            if img['mimeType'] == 'image/jpeg' and im.format != 'JPEG' or img['mimeType'] == 'image/png' and im.format != 'PNG':
                err(path, f'görsel {i} MIME türü yanlış')
        except Exception as e:  # noqa: BLE001
            err(path, f'görsel {i} çözülemedi: {e}')
    for m in gltf['materials']:
        pbr = m.get('pbrMetallicRoughness', {})
        for key in ('baseColorTexture',):
            if key in pbr and pbr[key]['index'] >= len(gltf.get('textures', [])):
                err(path, f'{m["name"]}: doku referansı geçersiz')
        if m.get('alphaMode') == 'MASK' and not m.get('doubleSided') and m.get('extras', {}).get('foliage'):
            err(path, f'{m["name"]}: yaprak kartları çift yüzlü olmalı')
    return gltf, roles, names, tris


def catalog_ids():
    src = open(os.path.join(ROOT, 'shared', 'catalog.ts'), encoding='utf8').read()
    items = re.findall(r"item\('(\w+)', '(\w+)', '(\w+)'", src)
    scenes = re.findall(r"scene\('(\w+)'", src)
    return [(folder, i) for _kind, folder, i in items] + [('scenes', s) for s in scenes]


def main():
    manifest = json.load(open(os.path.join(ROOT, 'shared', 'asset-manifest.json'), encoding='utf8'))
    checked = 0
    for folder, item_id in catalog_ids() + [('character', 'piril')]:
        path = os.path.join(ASSETS, 'models', folder, f'{item_id}.glb')
        if not os.path.exists(path):
            err(path, 'katalogdaki öğenin modeli yok')
            continue
        res = check_glb(path, folder)
        checked += 1
        if not res:
            continue
        gltf, roles, names, tris = res
        entry = manifest['models'].get(item_id)
        if not entry:
            err(path, 'manifestoda yok')
        elif entry['v'] != hashlib.sha256(open(path, 'rb').read()).hexdigest()[:10]:
            err(path, 'manifesto sürüm özeti güncel değil (generate.py yeniden çalıştır)')
        if folder == 'trees':
            if 'hull' not in roles or 'socket' not in roles:
                err(path, 'ağaçta placement_hull veya socket_top yok')
        if folder == 'scenes':
            rig = (roles.get('rig') or [{}])[0].get('extras', {}).get('rig')
            if not rig or not all(k in rig for k in ('camera', 'sun', 'hemi', 'fog', 'sky')):
                err(path, 'sahne rig bilgisi eksik')
            elif len(rig.get('points', [])) > 8:
                err(path, 'sahnede en fazla 8 nokta ışık olabilir')
        if folder == 'character':
            accs = {n['name'] for n in roles.get('accessory', [])}
            if accs != {'acc_scarf', 'acc_beanie', 'acc_lantern', 'acc_crown'}:
                err(path, f'Pırıl aksesuarları eksik: {accs}')
        if item_id.startswith('lights_') and 'lights' not in roles:
            err(path, 'ışık zincirinde ampul düğümü yok')
    for sid in [s for f, s in catalog_ids() if f == 'scenes']:
        p = os.path.join(ASSETS, 'env', f'{sid}.jpg')
        if not os.path.exists(p):
            err(p, 'ortam haritası yok')
    if errors:
        print('✗ Varlık doğrulaması başarısız:')
        for e in errors:
            print('  -', e)
        sys.exit(1)
    print(f"✓ {checked} model doğrulandı · toplam {manifest['totalBytes'] / 1048576:.1f} MB")


if __name__ == '__main__':
    main()
