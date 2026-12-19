// API sözleşmesindeki yanıt tipleri (istemci + sunucu).
import type { Transform } from './schemas.ts';
import type { SeasonPhase } from './season.ts';

export type Privacy = 'public' | 'unlisted' | 'friends' | 'private';

export interface PublicUser {
  id: string;
  email: string;
  handle: string;
  displayName: string;
  avatar: string;
  role: 'user' | 'admin';
  emailVerified: boolean;
  hasPassword: boolean;
  google: boolean;
  createdAt: string;
  settings: { emailNotifications: boolean; locale: 'tr' | 'en' };
  wallet: { balance: number };
}

export interface Access {
  deluxe: boolean;
  deluxeUntil: string | null;
  items: string[];
}

export interface SeasonInfo {
  id: string;
  phase: SeasonPhase;
  opensAt: string;
  unlockAt: string;
  closesAt: string;
  nextOpensAt: string;
  timezone: string;
  unlocked: boolean;
}

export interface SessionPayload {
  user: PublicUser | null;
  csrfToken: string | null;
  access: Access;
  season: SeasonInfo;
  serverTime: number;
  limits: { trees: number };
  // consentRegion 'eea': AEA/BK/İsviçre — reklam rızası Google'ın sertifikalı onay penceresiyle (CMP) alınır;
  // sitenin kendi çerez penceresi bu ziyaretçilere gösterilmez (çift pencere olmaz).
  features: { billing: boolean; google: boolean; push: boolean; consentRegion: 'eea' | 'other' };
}

export interface TreeSummary {
  id: string;
  slug: string;
  title: string;
  modelId: string;
  sceneId: string;
  topperId: string;
  privacy: Privacy;
  seasonId: string;
  stats: { ornaments: number; messages: number; views: number; gifts: number };
  createdAt: string;
  updatedAt: string;
  owner?: { displayName: string; avatar: string; handle: string };
}

export interface TreeDetail extends TreeSummary {
  allowMessages: boolean;
  allowOrnaments: boolean;
  allowGuests: boolean;
  revision: number;
  owner: { displayName: string; avatar: string; handle: string };
}

export interface TreeViewer {
  isOwner: boolean;
  canMessage: boolean;
  reason: string | null;
}

export interface LayoutItem {
  uid: string;
  catalogId: string;
  transform: Transform;
  visible: boolean;
}

export interface PublicOrnament {
  id: string;
  catalogId: string;
  kind: 'ornament' | 'gift';
  transform: Transform;
  senderName: string | null;
  createdAt: string;
  /** Yalnızca ağaç sahibine döner (süse dokununca mektubu açmak için). */
  messageId?: string;
}

export interface TreeCharacter {
  name: string;
  stage: number;
}

export interface MessageListItem {
  id: string;
  kind: 'note' | 'letter' | 'gift';
  giftId: string | null;
  anonymous: boolean;
  senderName: string | null;
  guest: boolean;
  ornamentId: string;
  status: 'visible' | 'hidden';
  createdAt: string;
  unlockAt: string;
  locked: boolean;
  read: boolean;
}

export interface MessageDetail extends MessageListItem {
  content: string;
}

export interface SentItem {
  id: string;
  kind: 'note' | 'letter' | 'gift';
  giftId: string | null;
  tree: { slug: string; title: string } | null;
  createdAt: string;
  unlockAt: string;
}

export interface FriendItem {
  id: string;
  user: { id: string; handle: string; displayName: string; avatar: string };
  status: 'pending' | 'accepted';
  direction: 'incoming' | 'outgoing' | 'mutual';
  since: string;
  trees?: Array<{ slug: string; title: string; sceneId: string }>;
}

export interface WalletInfo {
  balance: number;
  dailyClaimed: boolean;
  transactions: Array<{ amount: number; type: string; createdAt: string }>;
}

export interface CharacterInfo {
  name: string;
  stage: number;
  progress: number;
  nextAt: number | null;
  rewards: Array<{ stage: number; amount: number; reached: boolean; claimed: boolean }>;
}

export interface Paged<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  pages: number;
}

export interface ApiErrorBody {
  error: { code: string; message: string; requestId: string; details?: unknown; fields?: Array<{ path: string; message: string }> };
}
