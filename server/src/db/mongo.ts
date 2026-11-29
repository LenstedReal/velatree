// MongoDB Atlas adaptörü — resmi `mongodb` sürücüsü (v6) üzerinde ince bir katman.
// Servisler yalnızca types.ts'teki alt kümeyi kullandığı için davranış bellek
// adaptörüyle aynıdır. Bağlantı içe aktarma sırasında değil, açılışta kurulur.
import type { Collection, Database, Doc, Filter, FindOptions, Update, CollectionKey } from './types.ts';
import { DuplicateKeyError } from './types.ts';
import { COLLECTIONS, INDEXES } from './indexes.ts';
import { optionalImport, type Logger } from '../lib/util.ts';

interface DriverCursor {
  sort(s: unknown): DriverCursor;
  skip(n: number): DriverCursor;
  limit(n: number): DriverCursor;
  toArray(): Promise<any[]>;
}
interface DriverCollection {
  insertOne(doc: unknown): Promise<unknown>;
  insertMany(docs: unknown[], options?: unknown): Promise<unknown>;
  findOne(filter: unknown, options?: unknown): Promise<any>;
  find(filter: unknown, options?: unknown): DriverCursor;
  countDocuments(filter: unknown, options?: unknown): Promise<number>;
  updateOne(filter: unknown, update: unknown): Promise<{ matchedCount: number }>;
  updateMany(filter: unknown, update: unknown): Promise<{ matchedCount: number }>;
  findOneAndUpdate(filter: unknown, update: unknown, options: unknown): Promise<any>;
  replaceOne(filter: unknown, doc: unknown, options?: unknown): Promise<{ matchedCount: number; upsertedCount: number }>;
  deleteOne(filter: unknown): Promise<{ deletedCount: number }>;
  deleteMany(filter: unknown): Promise<{ deletedCount: number }>;
  createIndex(key: unknown, options?: unknown): Promise<string>;
}
interface DriverDb {
  collection(name: string): DriverCollection;
  command(cmd: unknown): Promise<unknown>;
}
interface DriverClient {
  connect(): Promise<unknown>;
  db(name: string): DriverDb;
  close(): Promise<void>;
}

const MAX_TIME_MS = 5_000;
const isDuplicate = (e: unknown) => (e as { code?: number } | null)?.code === 11000;

class MongoCollection<T extends Doc> implements Collection<T> {
  private readonly c: DriverCollection;
  constructor(c: DriverCollection) {
    this.c = c;
  }
  private rethrow(e: unknown): never {
    if (isDuplicate(e)) throw new DuplicateKeyError(String((e as { keyValue?: unknown }).keyValue ? JSON.stringify((e as { keyValue?: unknown }).keyValue) : 'unknown'));
    throw e;
  }
  async insertOne(doc: T) {
    try { await this.c.insertOne(doc); } catch (e) { this.rethrow(e); }
  }
  async insertMany(docs: T[]) {
    if (!docs.length) return;
    try { await this.c.insertMany(docs, { ordered: true }); } catch (e) { this.rethrow(e); }
  }
  async findOne(filter: Filter, options: Pick<FindOptions, 'projection' | 'sort'> = {}) {
    return (await this.c.findOne(filter, { projection: options.projection, sort: options.sort, maxTimeMS: MAX_TIME_MS })) as T | null;
  }
  async find(filter: Filter, options: FindOptions = {}) {
    let cursor = this.c.find(filter, { projection: options.projection, maxTimeMS: MAX_TIME_MS });
    if (options.sort) cursor = cursor.sort(options.sort);
    if (options.skip) cursor = cursor.skip(options.skip);
    if (options.limit) cursor = cursor.limit(options.limit);
    return (await cursor.toArray()) as T[];
  }
  async count(filter: Filter) {
    return this.c.countDocuments(filter, { maxTimeMS: MAX_TIME_MS });
  }
  async updateOne(filter: Filter, update: Update) {
    try { return (await this.c.updateOne(filter, update)).matchedCount; } catch (e) { this.rethrow(e); }
  }
  async updateMany(filter: Filter, update: Update) {
    return (await this.c.updateMany(filter, update)).matchedCount;
  }
  async findOneAndUpdate(filter: Filter, update: Update, options: { returnDocument?: 'before' | 'after' } = {}) {
    try {
      return (await this.c.findOneAndUpdate(filter, update, { returnDocument: options.returnDocument ?? 'after', includeResultMetadata: false })) as T | null;
    } catch (e) { this.rethrow(e); }
  }
  async replaceOne(filter: Filter, doc: T, options: { upsert?: boolean } = {}) {
    try {
      const r = await this.c.replaceOne(filter, doc, { upsert: Boolean(options.upsert) });
      return r.matchedCount + r.upsertedCount;
    } catch (e) { this.rethrow(e); }
  }
  async deleteOne(filter: Filter) {
    return (await this.c.deleteOne(filter)).deletedCount;
  }
  async deleteMany(filter: Filter) {
    return (await this.c.deleteMany(filter)).deletedCount;
  }
}

export async function ensureIndexes(db: DriverDb, log: Logger) {
  for (const [key, specs] of Object.entries(INDEXES) as Array<[CollectionKey, typeof INDEXES[CollectionKey]]>) {
    const col = db.collection(COLLECTIONS[key]);
    for (const spec of specs) {
      await col.createIndex(spec.key, {
        name: spec.name,
        ...(spec.unique ? { unique: true } : {}),
        ...(spec.sparse ? { sparse: true } : {}),
        ...(spec.expireAfterSeconds !== undefined ? { expireAfterSeconds: spec.expireAfterSeconds } : {}),
      });
    }
  }
  log.info('mongo_indexes_ready');
}

export async function connectMongo(uri: string, appName: string): Promise<{ client: DriverClient; db: (name: string) => DriverDb }> {
  const driver = await optionalImport<{ MongoClient: new (uri: string, options: object) => DriverClient }>('mongodb');
  if (!driver) throw new Error('`mongodb` paketi yüklü değil. `npm install` çalıştır.');
  const client = new driver.MongoClient(uri, { appName, maxPoolSize: 10, minPoolSize: 0, serverSelectionTimeoutMS: 10_000, retryWrites: true });
  await client.connect();
  return { client, db: (name: string) => client.db(name) };
}

export async function createMongoDatabase(uri: string, dbName: string, log: Logger, appName: string): Promise<Database> {
  const { client, db: getDb } = await connectMongo(uri, appName);
  const db = getDb(dbName);
  await ensureIndexes(db, log);
  const wrap = <T extends Doc>(key: CollectionKey) => new MongoCollection<T>(db.collection(COLLECTIONS[key]));
  return {
    kind: 'mongo',
    users: wrap('users'),
    sessions: wrap('sessions'),
    authTokens: wrap('authTokens'),
    trees: wrap('trees'),
    layouts: wrap('layouts'),
    decorations: wrap('decorations'),
    messages: wrap('messages'),
    entitlements: wrap('entitlements'),
    billingEvents: wrap('billingEvents'),
    checkouts: wrap('checkouts'),
    reports: wrap('reports'),
    blocks: wrap('blocks'),
    friendships: wrap('friendships'),
    walletTx: wrap('walletTx'),
    jobs: wrap('jobs'),
    pushSubscriptions: wrap('pushSubscriptions'),
    ping: async () => {
      try {
        await db.command({ ping: 1 });
        return true;
      } catch {
        return false;
      }
    },
    close: () => client.close(),
  };
}
