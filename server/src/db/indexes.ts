import type { CollectionKey } from './types.ts';

export interface IndexSpec {
  key: Record<string, 1 | -1>;
  unique?: boolean;
  sparse?: boolean;
  expireAfterSeconds?: number;
  name?: string;
}

// Koleksiyon adları (MongoDB) — kod içi anahtar → veritabanı adı
export const COLLECTIONS: Record<CollectionKey, string> = {
  users: 'users',
  sessions: 'sessions',
  authTokens: 'auth_tokens',
  trees: 'trees',
  layouts: 'tree_layouts',
  decorations: 'decorations',
  messages: 'messages',
  entitlements: 'entitlements',
  billingEvents: 'billing_events',
  checkouts: 'checkouts',
  reports: 'reports',
  blocks: 'blocks',
  friendships: 'friendships',
  walletTx: 'wallet_transactions',
  jobs: 'jobs',
  pushSubscriptions: 'push_subscriptions',
};

const DAY = 86_400;

export const INDEXES: Record<CollectionKey, IndexSpec[]> = {
  users: [
    { key: { normalizedEmail: 1 }, unique: true, name: 'uniq_email' },
    { key: { handle: 1 }, unique: true, name: 'uniq_handle' },
    { key: { googleSub: 1 }, unique: true, sparse: true, name: 'uniq_google' },
  ],
  friendships: [
    { key: { users: 1, status: 1 }, name: 'by_user' },
    { key: { receiverId: 1, status: 1 }, name: 'incoming' },
  ],
  walletTx: [{ key: { userId: 1, referenceId: 1 }, unique: true, name: 'uniq_reward' }],
  jobs: [],
  pushSubscriptions: [{ key: { userId: 1 }, name: 'by_user' }],
  sessions: [
    { key: { userId: 1 }, name: 'by_user' },
    { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: 'ttl_expires' },
  ],
  authTokens: [
    { key: { userId: 1, kind: 1 }, name: 'by_user_kind' },
    { key: { expiresAt: 1 }, expireAfterSeconds: 0, name: 'ttl_expires' },
  ],
  trees: [
    { key: { slug: 1 }, unique: true, name: 'uniq_slug' },
    { key: { ownerId: 1, createdAt: -1 }, name: 'by_owner' },
    { key: { privacy: 1, createdAt: -1 }, name: 'discover_new' },
    { key: { privacy: 1, 'stats.ornaments': -1 }, name: 'discover_popular' },
  ],
  layouts: [],
  decorations: [
    { key: { treeId: 1, createdAt: -1 }, name: 'by_tree' },
    { key: { messageId: 1 }, name: 'by_message' },
  ],
  messages: [
    { key: { treeId: 1, createdAt: -1 }, name: 'by_tree' },
    { key: { senderId: 1 }, name: 'by_sender' },
    { key: { ownerId: 1 }, name: 'by_owner' },
  ],
  entitlements: [
    { key: { userId: 1, status: 1 }, name: 'by_user' },
    { key: { subscriptionId: 1 }, name: 'by_subscription' },
    { key: { paymentId: 1 }, name: 'by_payment' },
  ],
  billingEvents: [{ key: { receivedAt: 1 }, expireAfterSeconds: 90 * DAY, name: 'ttl_received' }],
  checkouts: [
    { key: { userId: 1, createdAt: -1 }, name: 'by_user' },
    { key: { createdAt: 1 }, expireAfterSeconds: 30 * DAY, name: 'ttl_created' },
  ],
  reports: [{ key: { status: 1, createdAt: -1 }, name: 'queue' }],
  blocks: [{ key: { ownerId: 1, targetKey: 1 }, unique: true, name: 'uniq_block' }],
};
