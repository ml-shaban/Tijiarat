import { NotificationType } from '@prisma/client';

/** Which channels each type uses by default. User preferences can only switch things OFF. */
export interface TypeConfig {
  inApp: boolean; // stored in the notification centre (and pushed over the socket)
  push: boolean;
  email: boolean;
  mutable: boolean;
}

export const TYPE_CONFIG: Record<NotificationType, TypeConfig> = {
  // Chats have their own unread counters, so no notification-centre row; push only while the user is offline.
  NEW_MESSAGE: { inApp: false, push: true, email: false, mutable: true },
  LISTING_APPROVED: { inApp: true, push: true, email: false, mutable: true },
  LISTING_REJECTED: { inApp: true, push: true, email: true, mutable: true },
  LISTING_REMOVED: { inApp: true, push: true, email: true, mutable: false },
  LISTING_EXPIRED: { inApp: true, push: true, email: true, mutable: true },
  LISTING_FAVORITED: { inApp: true, push: false, email: false, mutable: true },
  FAVORITE_PRICE_DROP: { inApp: true, push: true, email: false, mutable: true },
  FAVORITE_SOLD: { inApp: true, push: false, email: false, mutable: true },
  REVIEW_RECEIVED: { inApp: true, push: true, email: false, mutable: true },
  SYSTEM: { inApp: true, push: true, email: false, mutable: false },
};

export const MUTABLE_TYPES = (Object.keys(TYPE_CONFIG) as NotificationType[]).filter((t) => TYPE_CONFIG[t].mutable);

export interface NotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  data?: Record<string, string>;
  /** Same key within `dedupeSeconds` -> only the first notification is created. */
  dedupeKey?: string;
  dedupeSeconds?: number;
}

const money = (n: number, currency: string) => `${currency} ${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
const clip = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Message texts in one place (the future i18n/templating seam). */
export const texts = {
  approved: (title: string) => ({ title: 'Listing approved', body: `Your listing "${clip(title)}" is now live.` }),
  rejected: (title: string, reason: string) => ({ title: 'Listing rejected', body: `"${clip(title)}" was rejected: ${clip(reason, 200)}` }),
  removed: (title: string, reason: string) => ({ title: 'Listing removed', body: `"${clip(title)}" was removed by a moderator: ${clip(reason, 200)}` }),
  expired: (title: string) => ({ title: 'Listing expired', body: `"${clip(title)}" has expired. Renew it to show it again.` }),
  favorited: (title: string) => ({ title: 'Someone saved your listing', body: `Your listing "${clip(title)}" was added to a favorites list.` }),
  priceDrop: (title: string, oldPrice: number, newPrice: number, currency: string) => ({
    title: 'Price drop',
    body: `"${clip(title)}" dropped from ${money(oldPrice, currency)} to ${money(newPrice, currency)}.`,
  }),
  soldFavorite: (title: string) => ({ title: 'Listing sold', body: `"${clip(title)}", which you saved, has been sold.` }),
  warned: (reason: string) => ({ title: 'Account warning', body: `A moderator warned your account: ${clip(reason, 200)}` }),
  suspended: (reason: string, until: Date | null) => ({
    title: 'Account suspended',
    body: `Your account is suspended${until ? ` until ${until.toISOString().slice(0, 10)}` : ''}: ${clip(reason, 200)}`,
  }),
  reviewReceived: (rating: number, listingTitle: string) => ({ title: 'New review', body: `You received a ${rating}-star review for "${clip(listingTitle)}".` }),
  reportResolved: (dismissed: boolean) => ({
    title: 'Report update',
    body: dismissed ? 'Thanks for your report. We reviewed it and found no violation.' : 'Thanks for your report. We reviewed it and took action.',
  }),
  newMessage: (sender: string, preview: string) => ({ title: sender, body: clip(preview, 120) }),
};
