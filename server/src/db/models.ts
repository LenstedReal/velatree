import type { Transform } from '../../../shared/schemas.ts';

export type Privacy = 'public' | 'unlisted' | 'friends' | 'private';
export type BillingMode = 'test_mode' | 'live_mode';

export interface UserDoc {
  _id: string;
  email: string;
  normalizedEmail: string;
  handle: string; // arkadaş daveti için benzersiz kullanıcı adı
  passwordHash: string; // Google ile açılan hesaplarda boş: şifre "Şifremi unuttum" ile sonradan belirlenebilir
  googleSub?: string; // Google hesabının kalıcı kimliği (bağlıysa)
  displayName: string;
  avatar: string;
  emailVerifiedAt: Date | null;
  accountStatus: 'active' | 'suspended';
  role: 'user' | 'admin';
  settings: { emailNotifications: boolean; locale: 'tr' | 'en' };
  billing: { dodoCustomerId?: string; dodoMode?: BillingMode }; // dodoMode: müşteri kimliğinin geldiği Dodo ortamı
  wallet: { balance: number };
  termsVersion: string;
  termsAcceptedAt: Date;
  createdAt: Date;
  updatedAt: Date;
  lastLoginAt: Date | null;
  passwordChangedAt: Date;
}

export interface SessionDoc {
  _id: string; // sha256(çerez değeri) — çerezin kendisi veritabanında tutulmaz
  userId: string;
  csrfToken: string;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  absoluteExpiresAt: Date;
  userAgent: string;
  ipPrefix: string;
}

export interface AuthTokenDoc {
  _id: string; // sha256(token)
  kind: 'verify_email' | 'reset_password';
  userId: string;
  email: string;
  createdAt: Date;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface TreeDoc {
  _id: string;
  ownerId: string;
  slug: string;
  title: string;
  modelId: string;
  sceneId: string;
  topperId: string;
  privacy: Privacy;
  allowMessages: boolean;
  allowOrnaments: boolean;
  allowGuests: boolean;
  seasonId: string;
  releaseAt: Date;
  revision: number;
  stats: { ornaments: number; messages: number; views: number; gifts: number };
  createdAt: Date;
  updatedAt: Date;
}

export interface LayoutDoc {
  _id: string; // treeId — sınırlı (en çok 400 öğe) tek belge, atomik kayıt
  items: Array<{ uid: string; catalogId: string; transform: Transform; visible: boolean }>;
  revision: number;
  updatedAt: Date;
}

export interface DecorationDoc {
  _id: string;
  treeId: string;
  ownerId: string;
  senderId: string | null;
  messageId: string | null;
  senderName: string | null;
  catalogId: string;
  kind: 'ornament' | 'gift';
  transform: Transform;
  status: 'visible' | 'hidden';
  createdAt: Date;
}

export interface MessageDoc {
  _id: string;
  treeId: string;
  ownerId: string;
  senderId: string | null;
  senderName: string | null;
  guest: boolean;
  anonymous: boolean;
  kind: 'note' | 'letter' | 'gift';
  giftId: string | null;
  sealedContent: string; // AES-256-GCM, kilit açılana kadar hiçbir yanıtta yok
  ornamentId: string;
  decorationId: string;
  status: 'visible' | 'hidden';
  seasonId: string;
  unlockAt: Date;
  readAt: Date | null;
  senderFingerprint: string;
  createdAt: Date;
}

export interface FriendshipDoc {
  _id: string; // küçük-büyük sıralı "a:b"
  users: [string, string];
  requesterId: string;
  receiverId: string;
  status: 'pending' | 'accepted';
  createdAt: Date;
  respondedAt: Date | null;
}

export interface WalletTxDoc {
  _id: string;
  userId: string;
  amount: number;
  type: 'daily' | 'first_tree' | 'message_sent' | 'message_received' | 'character' | 'unlock';
  referenceId: string; // aynı ödülün iki kez alınmasını engelleyen benzersiz anahtar
  createdAt: Date;
}

export interface PushSubscriptionDoc {
  _id: string; // sha256(endpoint)
  userId: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  userAgent: string;
  createdAt: Date;
  lastSuccessAt: Date | null;
  failures: number;
}

export interface JobDoc {
  _id: string; // ör. "notify-unlock:2026"
  status: 'running' | 'done';
  startedAt: Date;
  finishedAt: Date | null;
  processed: number;
}

export interface EntitlementDoc {
  _id: string; // `${userId}:${sku}`
  userId: string;
  sku: string;
  kind: 'deluxe' | 'item';
  status: 'active' | 'revoked';
  source: 'dodo' | 'grant' | 'snowflakes';
  /** Dodo kaynaklı kayıtlarda alındığı ortam. Eski kayıtlarda yoktur ve test_mode sayılır (canlı mod o güne dek hiç açılmadı). */
  mode?: BillingMode;
  paymentId: string | null;
  subscriptionId: string | null;
  accessUntil: Date | null;
  renewing: boolean;
  revokedReason: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface BillingEventDoc {
  _id: string; // webhook-id
  type: string;
  outcome: string;
  receivedAt: Date;
  paymentId?: string | null; // abonelik ödemesinin iadesinde hangi aboneliğe ait olduğunu bulmak için
  subscriptionId?: string | null;
}

export interface CheckoutDoc {
  _id: string; // Dodo checkout session id
  userId: string;
  sku: string;
  productId: string;
  createdAt: Date;
}

export interface ReportDoc {
  _id: string;
  reporterId: string | null;
  reporterFingerprint: string;
  targetType: 'message' | 'tree' | 'user';
  targetId: string;
  reason: string;
  note: string | null;
  status: 'open' | 'reviewed' | 'dismissed';
  createdAt: Date;
}

export interface BlockDoc {
  _id: string;
  ownerId: string;
  targetKey: string; // user:<id> | fp:<parmak izi>
  label: string;
  createdAt: Date;
}
