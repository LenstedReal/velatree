// Veritabanı belgelerini API yanıtlarına çevirir. Hassas alanlar (parola özeti,
// e-posta normalizasyonu, mühürlü içerik, parmak izleri) asla dışarı çıkmaz.
import type { MessageDoc, TreeDoc, UserDoc } from '../db/models.ts';
import type { MessageListItem, PublicUser, SeasonInfo, TreeDetail, TreeSummary } from '../../../shared/types.ts';
import { seasonInfo, type SeasonState } from '../../../shared/season.ts';

type OwnerView = Pick<UserDoc, 'displayName' | 'avatar' | 'handle'>;

export function toPublicUser(u: UserDoc): PublicUser {
  return {
    id: u._id,
    email: u.email,
    handle: u.handle,
    displayName: u.displayName,
    avatar: u.avatar,
    role: u.role,
    emailVerified: Boolean(u.emailVerifiedAt),
    hasPassword: Boolean(u.passwordHash),
    google: Boolean(u.googleSub),
    createdAt: u.createdAt.toISOString(),
    settings: { emailNotifications: u.settings.emailNotifications, locale: u.settings.locale },
    wallet: { balance: u.wallet?.balance ?? 0 },
  };
}

export function toSeasonInfo(s: SeasonState, timezone: string): SeasonInfo {
  return seasonInfo(s, timezone);
}

const ownerOf = (o?: OwnerView | null) => ({ displayName: o?.displayName ?? 'Silinmiş hesap', avatar: o?.avatar ?? 'av_snow', handle: o?.handle ?? '' });

export function toTreeSummary(t: TreeDoc, owner?: OwnerView | null): TreeSummary {
  return {
    id: t._id,
    slug: t.slug,
    title: t.title,
    modelId: t.modelId,
    sceneId: t.sceneId,
    topperId: t.topperId,
    privacy: t.privacy,
    seasonId: t.seasonId,
    stats: { ornaments: t.stats.ornaments, messages: t.stats.messages, views: t.stats.views, gifts: t.stats.gifts ?? 0 },
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    ...(owner !== undefined ? { owner: ownerOf(owner) } : {}),
  };
}

export function toTreeDetail(t: TreeDoc, owner: OwnerView | null): TreeDetail {
  return {
    ...toTreeSummary(t),
    allowMessages: t.allowMessages,
    allowOrnaments: t.allowOrnaments,
    allowGuests: t.allowGuests,
    revision: t.revision,
    owner: ownerOf(owner),
  };
}

export function toMessageItem(m: MessageDoc, now: number): MessageListItem {
  return {
    id: m._id,
    kind: m.kind,
    giftId: m.giftId ?? null,
    anonymous: m.anonymous,
    senderName: m.anonymous ? null : m.senderName,
    guest: m.guest,
    ornamentId: m.ornamentId,
    status: m.status,
    createdAt: m.createdAt.toISOString(),
    unlockAt: m.unlockAt.toISOString(),
    locked: now < m.unlockAt.getTime(),
    read: Boolean(m.readAt),
  };
}
