// 3D motorun tarayıcı gerektirmeyen parçaları: matematik, GLB ayrıştırıcı (tüm katalog modelleri),
// varlık manifestosu ve ortak sezon yardımcıları.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromTRS, invert, mat4, multiply, quatFromEuler, raySphere, rayTriangle, transformPoint } from '../../client/src/engine/math.ts';
import { parseGLB } from '../../client/src/engine/gltf.ts';
import { ALL_ITEMS, SCENES } from '../../shared/catalog.ts';
import { CLOSED_ALLOW, allowedWhenClosed, rulesFromEnv, seasonInfo, seasonState } from '../../shared/season.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const manifest = JSON.parse(await readFile(path.join(root, 'shared/asset-manifest.json'), 'utf8')) as { models: Record<string, { url: string; v: string; bytes: number }> };

test('matematik: TRS, ters matris ve ışın kesişimleri', () => {
  const m = fromTRS(mat4(), [1, 2, 3], quatFromEuler(0.3, -1.1, 0.2), [1.5, 1.5, 1.5]);
  const inv = invert(mat4(), m)!;
  const id = multiply(mat4(), m, inv);
  for (let i = 0; i < 16; i++) assert.ok(Math.abs(id[i] - (i % 5 === 0 ? 1 : 0)) < 1e-5, `birim matris ${i}`);
  const p = transformPoint(m, [0, 0, 0]);
  assert.deepEqual(p.map((x) => Math.round(x * 1000) / 1000), [1, 2, 3]);
  const ray = { origin: [0, 0, -5] as [number, number, number], dir: [0, 0, 1] as [number, number, number] };
  assert.ok(Math.abs(rayTriangle(ray, [-1, -1, 0], [1, -1, 0], [0, 1, 0]) - 5) < 1e-6);
  assert.equal(rayTriangle(ray, [5, 5, 0], [6, 5, 0], [5, 6, 0]), -1);
  assert.ok(Math.abs(raySphere(ray, [0, 0, 0], 1) - 4) < 1e-6);
});

test('manifesto her katalog öğesini ve Pırıl’ı kapsar, özetler dosyalarla eşleşir', async () => {
  const ids = [...ALL_ITEMS.map((i) => i.id), 'piril'];
  for (const id of ids) {
    const entry = manifest.models[id];
    assert.ok(entry, `${id} manifestoda yok`);
    const buf = await readFile(path.join(root, 'client/public/assets', entry.url));
    assert.equal(createHash('sha256').update(buf).digest('hex').slice(0, 10), entry.v, `${id} sürüm özeti`);
  }
});

test('GLB ayrıştırıcı: tüm modeller okunur, roller ve sınırlar mantıklı', async () => {
  for (const [id, entry] of Object.entries(manifest.models)) {
    const buf = await readFile(path.join(root, 'client/public/assets', entry.url));
    const model = parseGLB(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    assert.ok(model.meshes.length > 0 || model.nodes.length > 0, `${id} boş`);
    for (const mesh of model.meshes) {
      for (const p of mesh.primitives) {
        const n = p.positions.length / 3;
        assert.equal(p.normals.length, n * 3, `${id} normal sayısı`);
        assert.equal(p.uvs.length, n * 2, `${id} uv sayısı`);
        if (p.colors) assert.equal(p.colors.length, n * 4, `${id} renk sayısı`);
        let max = 0;
        for (const i of p.indices) if (i > max) max = i;
        assert.ok(max < n, `${id} indeks taşması`);
        assert.ok(p.material < model.materials.length, `${id} malzeme`);
      }
    }
    const size = Math.max(model.max[0] - model.min[0], model.max[1] - model.min[1], model.max[2] - model.min[2]);
    assert.ok(Number.isFinite(size) && size > 0.01 && size < 300, `${id} sınırlar: ${size}`);
    if (entry.url.includes('/trees/')) {
      assert.ok(model.nodes.some((nd) => nd.extras.role === 'hull'), `${id} placement_hull yok`);
      const socket = model.nodes.find((nd) => nd.name === 'socket_top');
      assert.ok(socket && Math.abs(socket.local[13] - 2.4) < 0.05, `${id} socket_top yüksekliği`);
      assert.ok(model.max[1] > 2.2 && model.max[1] < 2.7, `${id} ağaç yüksekliği ${model.max[1]}`);
    }
    if (entry.url.includes('/ornaments/')) {
      assert.ok(model.max[1] <= 0.02 && model.min[1] > -0.25, `${id} süs asma noktası orijinde olmalı (${model.min[1]}..${model.max[1]})`);
    }
    if (entry.url.includes('/gifts/') || entry.url.includes('/toppers/')) assert.ok(model.min[1] > -0.01, `${id} y=0'a oturmalı`);
    if (entry.url.includes('/scenes/')) {
      const rig = model.nodes.find((nd) => nd.extras.role === 'rig')?.extras.rig as Record<string, unknown> | undefined;
      assert.ok(rig && rig.camera && rig.sun && rig.hemi, `${id} rig`);
    }
    if (id === 'piril') {
      const acc = model.nodes.filter((nd) => nd.extras.role === 'accessory').map((nd) => nd.name).sort();
      assert.deepEqual(acc, ['acc_beanie', 'acc_crown', 'acc_lantern', 'acc_scarf']);
    }
    if (id.startsWith('lights_')) {
      const bulbs = model.nodes.find((nd) => nd.name === 'bulbs');
      assert.ok(bulbs?.instances && bulbs.instances.count > 100 && bulbs.instances.colors, `${id} örneklenmiş ampuller`);
    }
  }
  assert.equal(SCENES.filter((s) => manifest.models[s.id]).length, SCENES.length);
});

test('sezon: kenar ve sunucu aynı takvimi ve izin listesini kullanır', () => {
  const rules = rulesFromEnv({});
  const nov24 = Date.parse('2026-11-24T00:00:00+03:00');
  assert.equal(seasonState(nov24 - 1, rules).phase, 'closed');
  assert.equal(seasonState(nov24, rules).phase, 'open');
  assert.equal(seasonState(Date.parse('2027-01-01T00:00:00+03:00'), rules).phase, 'reveal');
  assert.equal(seasonState(Date.parse('2027-02-01T00:00:00+03:00'), rules).phase, 'closed');
  const info = seasonInfo(seasonState(Date.parse('2026-12-10T12:00:00+03:00'), rules));
  assert.equal(info.id, '2026');
  assert.equal(info.unlockAt, '2026-12-31T21:00:00.000Z');
  assert.ok(allowedWhenClosed('GET', '/api/v1/season'));
  assert.ok(allowedWhenClosed('POST', '/api/v1/billing/webhooks/dodo'));
  assert.ok(allowedWhenClosed('DELETE', '/api/v1/users/me'));
  assert.ok(!allowedWhenClosed('POST', '/api/v1/trees'));
  assert.ok(!allowedWhenClosed('GET', '/api/v1/trees/discover'));
  assert.ok(CLOSED_ALLOW.length >= 8);
  const custom = rulesFromEnv({ SEASON_OVERRIDE_OPENS_AT: '2026-06-01T00:00:00Z', SEASON_OVERRIDE_UNLOCK_AT: '2026-06-10T00:00:00Z', SEASON_OVERRIDE_CLOSES_AT: '2026-06-20T00:00:00Z' });
  assert.equal(seasonState(Date.parse('2026-06-05T00:00:00Z'), custom).phase, 'open');
  assert.equal(rulesFromEnv({ SEASON_OPEN_MONTH_DAY: '12-01' }).openDay, 1);
});
