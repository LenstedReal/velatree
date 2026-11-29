import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startTestApp, type TestApp } from './helpers.ts';

// Tek servis modu (SERVE_CLIENT=true): derlenmiş site Express'ten sunulur.
describe('Tek servis modu: statik dosyalar ve SPA yönlendirmesi', () => {
  let app: TestApp;
  let dist: string;
  before(async () => {
    dist = await mkdtemp(path.join(tmpdir(), 'vgt-dist-'));
    await mkdir(path.join(dist, 'assets'), { recursive: true });
    await writeFile(path.join(dist, 'index.html'), '<!doctype html><title>Vela Glow Tree</title><div id="root" data-spa="1"></div>');
    await writeFile(path.join(dist, 'assets', 'app-ABCDEFGH.js'), 'console.log(1)');
    await writeFile(path.join(dist, 'robots.txt'), 'User-agent: *\n');
    app = await startTestApp({ SERVE_CLIENT: 'true', CLIENT_DIST_DIR: dist });
  });
  after(async () => {
    await app.close();
    await rm(dist, { recursive: true, force: true });
  });

  const get = (p: string) => fetch(app.origin + p, { headers: { Accept: 'text/html' } });

  test('noktalı kullanıcı adı yolu (/u/elif.6423) uygulamayı açar, 404 vermez', async () => {
    for (const p of ['/u/elif.6423', '/u/deniz.kaya.0001', '/t/ab12cd', '/inbox', '/']) {
      const res = await get(p);
      assert.equal(res.status, 200, p);
      assert.match(res.headers.get('content-type') ?? '', /text\/html/, p);
      assert.match(await res.text(), /data-spa="1"/, p);
    }
  });

  test('gerçek dosyalar sunulur; eksik paket dosyası HTML ile maskelenmez', async () => {
    const js = await get('/assets/app-ABCDEFGH.js');
    assert.equal(js.status, 200);
    assert.match(js.headers.get('cache-control') ?? '', /immutable/);
    assert.equal(await js.text(), 'console.log(1)');
    assert.equal((await get('/robots.txt')).status, 200);
    const missing = await get('/assets/app-ZZZZZZZZ.js');
    assert.equal(missing.status, 404);
    assert.doesNotMatch(await missing.text(), /data-spa/);
    assert.equal((await get('/missing-model.glb')).status, 404);
  });

  test('bilinmeyen API yolları JSON 404 döner', async () => {
    const res = await fetch(app.origin + '/api/v1/yok-boyle-bir-yer', { headers: { Accept: 'application/json', Origin: app.origin } });
    assert.equal(res.status, 404);
    assert.equal((await res.json()).error.code, 'NOT_FOUND');
  });
});
