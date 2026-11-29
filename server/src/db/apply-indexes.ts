// Kullanım: MONGO_URI=... MONGO_DB_NAME=velatree npm run db:indexes
// İndeksleri tekrar tekrar güvenle uygular (createIndex idempotenttir).
import { connectMongo, ensureIndexes } from './mongo.ts';
import { createLogger } from '../lib/util.ts';

const uri = process.env.MONGO_URI;
if (!uri) {
  console.error('MONGO_URI tanımlı değil.');
  process.exit(1);
}
const log = createLogger('info', { task: 'indexes' });
const { client, db } = await connectMongo(uri, 'velatree-indexes');
try {
  await ensureIndexes(db(process.env.MONGO_DB_NAME ?? 'velatree'), log);
} finally {
  await client.close();
}
