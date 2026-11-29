// Üretim giriş noktası (Render): gerçek Express 5 ile başlar.
import express from 'express';
import type { ExpressLike } from './http/kit.ts';
import { startServer } from './server.ts';

startServer(express as unknown as ExpressLike).catch((err: Error) => {
  console.error(JSON.stringify({ level: 'fatal', msg: 'boot_failed', error: err.message }));
  process.exit(1);
});
