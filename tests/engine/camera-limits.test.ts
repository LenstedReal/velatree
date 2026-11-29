// Kamera sahne nesnelerine (kulübe duvarı, şömine, ev, çit, tepe) girmesin: güvenli mesafe tablosu.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { limitAt, type CameraLimitMap } from '../../client/src/engine/controls.ts';
import limits from '../../shared/camera-limits.json' with { type: 'json' };

const L = limits as Record<string, CameraLimitMap>;
const deg = Math.PI / 180;

describe('Kamera güvenli mesafe tablosu', () => {
  test('her sahne için tablo var ve boyutları doğru', () => {
    for (const id of ['aurora', 'winter_village', 'cozy_cabin', 'frozen_lake', 'candy_wonderland', 'golden_sunset']) {
      const m = L[id];
      assert.ok(m, id);
      assert.equal(m.d.length, m.rows * m.cols, id);
      assert.ok(m.d.every((v) => v >= 1.2 && v <= 10), id);
    }
  });

  test('kulübede kamera hiçbir yönde duvarların ya da tavanın dışına çıkamaz', () => {
    const m = L.cozy_cabin;
    const t = [0, 1.15, 0];
    for (let a = 0; a < 360; a += 3) {
      for (const e of [-4, 0, 5, 9, 13, 16, 22]) {
        const yaw = a * deg, el = e * deg, d = limitAt(m, yaw, el);
        const eye = [t[0] + Math.sin(yaw) * Math.cos(el) * d, t[1] + Math.sin(el) * d, t[2] + Math.cos(yaw) * Math.cos(el) * d];
        assert.ok(Math.abs(eye[0]) < 6 && Math.abs(eye[2]) < 6 && eye[1] < 3.3, `yaw ${a}° elev ${e}° → ${eye.map((v) => v.toFixed(2)).join(',')}`);
      }
    }
  });

  test('komşu örneklerin en küçüğü alınır; yatay açı 360° sarar; tablo yoksa sınır yok', () => {
    const m: CameraLimitMap = { e0: 0, e1: 10, rows: 2, cols: 4, d: [5, 4, 6, 7, 3, 9, 9, 9] };
    assert.equal(limitAt(m, 0, 0), 3); // (0,0)=5 (1,0)=4 (0,1)=3 (1,1)=9
    assert.equal(limitAt(m, 2 * Math.PI, 0), 3);
    assert.equal(limitAt(m, -Math.PI / 2 + 0.01, 10 * deg), 3); // son sütun 0. sütuna sarar
    assert.equal(limitAt(null, 1, 1), Infinity);
  });
});
