// Test/önizleme sunucusu: Express 5 kuruluysa onu, değilse uyumlu test ikamesini kullanır.
// Uçtan uca test bu girişle çalışır; CI'da gerçek Express kurulu olduğundan gerçek yol sınanır.
import type { ExpressLike } from '../../server/src/http/kit.ts';
import { startServer } from '../../server/src/server.ts';

let express: ExpressLike;
let label = 'express';
try {
  express = (await import('express')).default as unknown as ExpressLike;
} catch {
  express = (await import('./express-shim.ts')).default as unknown as ExpressLike;
  label = 'express-shim';
}
await startServer(express, label);
