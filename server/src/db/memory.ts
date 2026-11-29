// Test ve yerel geliştirme için bellek içi veritabanı. MongoDB'nin servislerde
// kullanılan alt kümesini (eşitlik, $in/$nin/$ne, $gt/$gte/$lt/$lte, $exists,
// $or; $set/$unset/$inc) aynı anlamlarla uygular ve unique indeksleri zorlar.
import type { Collection, Database, Doc, Filter, FindOptions, Update, CollectionKey } from './types.ts';
import { DuplicateKeyError } from './types.ts';
import { INDEXES } from './indexes.ts';

type Any = Record<string, any>;

const isOperatorObject = (v: unknown): v is Any =>
  v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && Object.keys(v).length > 0 && Object.keys(v).every((k) => k.startsWith('$'));

const getPath = (obj: Any, path: string): unknown => path.split('.').reduce<any>((acc, k) => (acc == null ? undefined : acc[k]), obj);

function setPath(obj: Any, path: string, value: unknown) {
  const keys = path.split('.');
  let cur: Any = obj;
  for (let i = 0; i < keys.length - 1; i++) {
    const k = keys[i] as string;
    if (cur[k] == null || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k];
  }
  cur[keys[keys.length - 1] as string] = value;
}

function unsetPath(obj: Any, path: string) {
  const keys = path.split('.');
  const parent = keys.length > 1 ? (getPath(obj, keys.slice(0, -1).join('.')) as Any | undefined) : obj;
  if (parent && typeof parent === 'object') delete parent[keys[keys.length - 1] as string];
}

const norm = (v: unknown) => (v instanceof Date ? v.getTime() : v);

function equals(a: unknown, b: unknown): boolean {
  if (b === null) return a === null || a === undefined;
  if (Array.isArray(a) && !Array.isArray(b)) return a.some((x) => equals(x, b));
  if (norm(a) === norm(b)) return true;
  return typeof a === 'object' && typeof b === 'object' && a !== null && JSON.stringify(a) === JSON.stringify(b);
}

function compare(a: unknown, b: unknown): number {
  const x = norm(a) as any;
  const y = norm(b) as any;
  if (x === y) return 0;
  if (x === undefined || x === null) return -1;
  if (y === undefined || y === null) return 1;
  return x < y ? -1 : 1;
}

export function matches(doc: Any, filter: Filter): boolean {
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$or') {
      if (!(cond as Filter[]).some((f) => matches(doc, f))) return false;
      continue;
    }
    const value = getPath(doc, key);
    if (isOperatorObject(cond)) {
      for (const [op, arg] of Object.entries(cond)) {
        switch (op) {
          case '$eq': if (!equals(value, arg)) return false; break;
          case '$ne': if (equals(value, arg)) return false; break;
          case '$in': if (!(arg as unknown[]).some((a) => equals(value, a))) return false; break;
          case '$nin': if ((arg as unknown[]).some((a) => equals(value, a))) return false; break;
          case '$gt': if (value == null || compare(value, arg) <= 0) return false; break;
          case '$gte': if (value == null || compare(value, arg) < 0) return false; break;
          case '$lt': if (value == null || compare(value, arg) >= 0) return false; break;
          case '$lte': if (value == null || compare(value, arg) > 0) return false; break;
          case '$exists': if ((value !== undefined) !== Boolean(arg)) return false; break;
          default: throw new Error(`Desteklenmeyen sorgu operatörü: ${op}`);
        }
      }
    } else if (!equals(value, cond)) {
      return false;
    }
  }
  return true;
}

function applyUpdate(doc: Any, update: Update) {
  for (const op of Object.keys(update)) if (!['$set', '$unset', '$inc'].includes(op)) throw new Error(`Desteklenmeyen güncelleme: ${op}`);
  for (const [k, v] of Object.entries(update.$set ?? {})) setPath(doc, k, structuredClone(v));
  for (const k of Object.keys(update.$unset ?? {})) unsetPath(doc, k);
  for (const [k, v] of Object.entries(update.$inc ?? {})) setPath(doc, k, (Number(getPath(doc, k)) || 0) + v);
}

class MemoryCollection<T extends Doc> implements Collection<T> {
  private readonly docs = new Map<string, T>();
  private readonly uniques: string[][];

  constructor(uniques: string[][]) {
    this.uniques = uniques;
  }

  private assertUnique(candidate: T, ignoreId?: string) {
    if (candidate._id !== ignoreId && this.docs.has(candidate._id)) throw new DuplicateKeyError('_id');
    for (const fields of this.uniques) {
      for (const other of this.docs.values()) {
        if (other._id === ignoreId || other._id === candidate._id) continue;
        if (fields.every((f) => getPath(candidate as Any, f) !== undefined && equals(getPath(other as Any, f), getPath(candidate as Any, f)))) {
          throw new DuplicateKeyError(fields.join(','));
        }
      }
    }
  }

  private select(filter: Filter, sort?: FindOptions['sort']): T[] {
    const out = [...this.docs.values()].filter((d) => matches(d as Any, filter));
    if (sort) {
      const entries = Object.entries(sort);
      out.sort((a, b) => {
        for (const [k, dir] of entries) {
          const c = compare(getPath(a as Any, k), getPath(b as Any, k));
          if (c) return c * dir;
        }
        return 0;
      });
    }
    return out;
  }

  private project(doc: T, projection?: FindOptions['projection']): T {
    if (!projection) return structuredClone(doc);
    const include = Object.entries(projection).filter(([, v]) => v === 1).map(([k]) => k);
    if (include.length) {
      const o: Any = projection._id === 0 ? {} : { _id: doc._id };
      for (const k of include) {
        const v = getPath(doc as Any, k);
        if (v !== undefined) setPath(o, k, structuredClone(v));
      }
      return o as T;
    }
    const o = structuredClone(doc) as Any;
    for (const [k, v] of Object.entries(projection)) if (v === 0) unsetPath(o, k);
    return o as T;
  }

  async insertOne(doc: T) {
    const copy = structuredClone(doc);
    this.assertUnique(copy);
    this.docs.set(copy._id, copy);
  }

  async insertMany(docs: T[]) {
    for (const d of docs) await this.insertOne(d);
  }

  async findOne(filter: Filter, options: Pick<FindOptions, 'projection' | 'sort'> = {}) {
    const doc = this.select(filter, options.sort)[0];
    return doc ? this.project(doc, options.projection) : null;
  }

  async find(filter: Filter, options: FindOptions = {}) {
    let out = this.select(filter, options.sort);
    if (options.skip) out = out.slice(options.skip);
    if (options.limit) out = out.slice(0, options.limit);
    return out.map((d) => this.project(d, options.projection));
  }

  async count(filter: Filter) {
    return this.select(filter).length;
  }

  async updateOne(filter: Filter, update: Update) {
    const doc = this.select(filter)[0];
    if (!doc) return 0;
    const next = structuredClone(doc) as Any;
    applyUpdate(next, update);
    this.assertUnique(next as T, doc._id);
    this.docs.set(doc._id, next as T);
    return 1;
  }

  async updateMany(filter: Filter, update: Update) {
    const list = this.select(filter);
    for (const doc of list) {
      const next = structuredClone(doc) as Any;
      applyUpdate(next, update);
      this.docs.set(doc._id, next as T);
    }
    return list.length;
  }

  async findOneAndUpdate(filter: Filter, update: Update, options: { returnDocument?: 'before' | 'after' } = {}) {
    const doc = this.select(filter)[0];
    if (!doc) return null;
    const before = structuredClone(doc);
    const next = structuredClone(doc) as Any;
    applyUpdate(next, update);
    this.assertUnique(next as T, doc._id);
    this.docs.set(doc._id, next as T);
    return structuredClone(options.returnDocument === 'before' ? before : (next as T));
  }

  async replaceOne(filter: Filter, doc: T, options: { upsert?: boolean } = {}) {
    const existing = this.select(filter)[0];
    if (!existing) {
      if (!options.upsert) return 0;
      await this.insertOne(doc);
      return 1;
    }
    const copy = structuredClone(doc);
    this.assertUnique(copy, existing._id);
    this.docs.delete(existing._id);
    this.docs.set(copy._id, copy);
    return 1;
  }

  async deleteOne(filter: Filter) {
    const doc = this.select(filter)[0];
    if (!doc) return 0;
    this.docs.delete(doc._id);
    return 1;
  }

  async deleteMany(filter: Filter) {
    const list = this.select(filter);
    for (const d of list) this.docs.delete(d._id);
    return list.length;
  }
}

export function createMemoryDatabase(): Database {
  const make = <T extends Doc>(name: CollectionKey) => new MemoryCollection<T>(INDEXES[name].filter((i) => i.unique).map((i) => Object.keys(i.key)));
  return {
    kind: 'memory',
    users: make('users'),
    sessions: make('sessions'),
    authTokens: make('authTokens'),
    trees: make('trees'),
    layouts: make('layouts'),
    decorations: make('decorations'),
    messages: make('messages'),
    entitlements: make('entitlements'),
    billingEvents: make('billingEvents'),
    checkouts: make('checkouts'),
    reports: make('reports'),
    blocks: make('blocks'),
    friendships: make('friendships'),
    walletTx: make('walletTx'),
    jobs: make('jobs'),
    pushSubscriptions: make('pushSubscriptions'),
    ping: async () => true,
    close: async () => {},
  };
}
