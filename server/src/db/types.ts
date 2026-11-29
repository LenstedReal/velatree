import type {
  AuthTokenDoc, BillingEventDoc, BlockDoc, CheckoutDoc, DecorationDoc, EntitlementDoc, FriendshipDoc, JobDoc, PushSubscriptionDoc, LayoutDoc, MessageDoc, ReportDoc, SessionDoc, TreeDoc, UserDoc, WalletTxDoc,
} from './models.ts';

export interface Doc {
  _id: string;
}

// Servisler yalnızca bu alt kümeyi kullanır; böylece aynı kod hem MongoDB'de
// hem de testlerdeki bellek adaptöründe birebir çalışır.
export type Filter = Record<string, unknown>;

export interface Update {
  $set?: Record<string, unknown>;
  $unset?: Record<string, '' | 1 | true>;
  $inc?: Record<string, number>;
}

export interface FindOptions {
  sort?: Record<string, 1 | -1>;
  skip?: number;
  limit?: number;
  projection?: Record<string, 0 | 1>;
}

export interface Collection<T extends Doc> {
  insertOne(doc: T): Promise<void>;
  insertMany(docs: T[]): Promise<void>;
  findOne(filter: Filter, options?: Pick<FindOptions, 'projection' | 'sort'>): Promise<T | null>;
  find(filter: Filter, options?: FindOptions): Promise<T[]>;
  count(filter: Filter): Promise<number>;
  updateOne(filter: Filter, update: Update): Promise<number>;
  updateMany(filter: Filter, update: Update): Promise<number>;
  findOneAndUpdate(filter: Filter, update: Update, options?: { returnDocument?: 'before' | 'after' }): Promise<T | null>;
  replaceOne(filter: Filter, doc: T, options?: { upsert?: boolean }): Promise<number>;
  deleteOne(filter: Filter): Promise<number>;
  deleteMany(filter: Filter): Promise<number>;
}

export class DuplicateKeyError extends Error {
  readonly key: string;
  constructor(key: string) {
    super(`Yinelenen anahtar: ${key}`);
    this.key = key;
  }
}

export interface Database {
  kind: 'mongo' | 'memory';
  users: Collection<UserDoc>;
  sessions: Collection<SessionDoc>;
  authTokens: Collection<AuthTokenDoc>;
  trees: Collection<TreeDoc>;
  layouts: Collection<LayoutDoc>;
  decorations: Collection<DecorationDoc>;
  messages: Collection<MessageDoc>;
  entitlements: Collection<EntitlementDoc>;
  billingEvents: Collection<BillingEventDoc>;
  checkouts: Collection<CheckoutDoc>;
  reports: Collection<ReportDoc>;
  blocks: Collection<BlockDoc>;
  friendships: Collection<FriendshipDoc>;
  walletTx: Collection<WalletTxDoc>;
  jobs: Collection<JobDoc>;
  pushSubscriptions: Collection<PushSubscriptionDoc>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

export type CollectionKey = Exclude<keyof Database, 'kind' | 'ping' | 'close'>;
