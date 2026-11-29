// Yerel geliştirme: istemciyi derler (değişiklikte yeniden), API'yi bellek veritabanıyla başlatır.
// Kullanım: npm run dev [-- --season=open|reveal|closed] [--port=3000]
//   --season ile sezon evresini taklit edebilirsin (SEASON_OVERRIDE_* değişkenleri ayarlanır).
import { spawn } from 'node:child_process';
import { watch } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (n, d) => (process.argv.find((a) => a.startsWith(`--${n}=`))?.split('=')[1] ?? d);
const port = arg('port', '3000');
const phase = arg('season', '');
const DAY = 86_400_000;
const now = Date.now();
const override = phase === 'open' ? [now - DAY, now + 20 * DAY, now + 50 * DAY] : phase === 'reveal' ? [now - 40 * DAY, now - DAY, now + 20 * DAY] : phase === 'closed' ? [now + 60 * DAY, now + 90 * DAY, now + 120 * DAY] : null;
const seasonEnv = override ? { SEASON_OVERRIDE_OPENS_AT: new Date(override[0]).toISOString(), SEASON_OVERRIDE_UNLOCK_AT: new Date(override[1]).toISOString(), SEASON_OVERRIDE_CLOSES_AT: new Date(override[2]).toISOString() } : {};

const env = { ...process.env, NODE_ENV: 'development', PORT: port, HOST: '127.0.0.1', APP_BASE_URL: `http://127.0.0.1:${port}`, SERVE_CLIENT: 'true', DB_DRIVER: 'memory', MAIL_TRANSPORT: 'outbox', LOG_LEVEL: 'info', ...seasonEnv };

function build() {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, ['scripts/build-client.mjs'], { cwd: root, env, stdio: 'inherit' });
    p.on('exit', resolve);
  });
}

await build();
const server = spawn(process.execPath, ['server/src/main.ts'], { cwd: root, env, stdio: 'inherit' });
console.log(`\n✦ Vela Glow Tree → http://127.0.0.1:${port}${phase ? `  (sezon: ${phase})` : ''}\n  E-postalar: http://127.0.0.1:${port}/api/v1/dev/outbox\n`);

let timer;
watch(path.join(root, 'client/src'), { recursive: true }, () => {
  clearTimeout(timer);
  timer = setTimeout(() => { console.log('↻ istemci yeniden derleniyor…'); void build(); }, 250);
});
const stop = () => { server.kill('SIGTERM'); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
