// Çerez rızası bölgesi: AEA/BK/İsviçre ziyaretçilerine Google'ın onay penceresi, diğerlerine sitenin penceresi.
// Ülke yalnızca imzalı kenar isteğinden (X-Edge-Auth) okunur; başkasının gönderdiği başlık yok sayılır.
// Eski adres taşıması: EXTRA_ORIGINS'teki köken de kabul edilir.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { consentRegion } from '../../server/src/modules/auth/routes.ts';
import { startTestApp, type TestApp } from './helpers.ts';

describe('çerez rızası bölgesi', () => {
  test('AEA, Birleşik Krallık ve İsviçre "eea"; Türkiye ve diğerleri "other"', () => {
    for (const cc of ['DE', 'FR', 'NL', 'IE', 'NO', 'IS', 'LI', 'GB', 'CH']) assert.equal(consentRegion(cc), 'eea', cc);
    for (const cc of ['TR', 'US', 'AZ', '', 'XX']) assert.equal(consentRegion(cc), 'other', cc || '(boş)');
  });

  describe('oturum yanıtı', () => {
    const EDGE = 'kenar-sirri-0123456789abcdef';
    let app: TestApp;
    before(async () => { app = await startTestApp({ TRUST_PROXY: 'edge', EDGE_SHARED_SECRET: EDGE }); });
    after(async () => { await app.close(); });

    test('imzalı kenar isteğinde ülke kullanılır', async () => {
      const r = await app.client().req('GET', '/api/v1/session', undefined, { 'X-Edge-Auth': EDGE, 'X-Client-IP': '203.0.113.9', 'X-Client-Country': 'de' });
      assert.equal(r.status, 200);
      assert.equal(r.json.features.consentRegion, 'eea');
    });

    test('imzasız istekte ülke başlığı yok sayılır', async () => {
      const r = await app.client().req('GET', '/api/v1/session', undefined, { 'X-Client-Country': 'DE' });
      assert.notEqual(r.status, 200, 'kenar dışı istek reddedilir');
      const ok = await app.client().req('GET', '/api/v1/session', undefined, { 'X-Edge-Auth': EDGE, 'X-Client-IP': '203.0.113.9' });
      assert.equal(ok.json.features.consentRegion, 'other');
    });
  });

  describe('eski adres (EXTRA_ORIGINS)', () => {
    let app: TestApp;
    before(async () => { app = await startTestApp({ EXTRA_ORIGINS: 'https://eski.example' }); });
    after(async () => { await app.close(); });

    test('listedeki eski köken kabul edilir, başkası reddedilir', async () => {
      const ok = await app.client().post('/api/v1/auth/login', { email: 'yok@example.com', password: 'yanlis-sifre-123' }, { Origin: 'https://eski.example' });
      assert.notEqual(ok.json?.error?.code, 'ORIGIN_NOT_ALLOWED');
      const bad = await app.client().post('/api/v1/auth/login', { email: 'yok@example.com', password: 'yanlis-sifre-123' }, { Origin: 'https://kotu-site.example' });
      assert.equal(bad.json.error.code, 'ORIGIN_NOT_ALLOWED');
    });
  });
});
