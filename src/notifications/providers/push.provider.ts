export const PUSH_PROVIDER = Symbol('PUSH_PROVIDER');

export interface PushMessage {
  title: string;
  body: string;
  /** Flat string map (FCM/APNs data payloads only carry strings). */
  data: Record<string, string>;
}

export interface PushResult {
  /** Tokens the platform says are dead (uninstalled app, expired token): the caller deletes them. */
  invalidTokens: string[];
}

/** Implement for FCM (Android/Web) and APNs (iOS), then bind in NotificationsModule. */
export interface PushProvider {
  send(tokens: string[], message: PushMessage): Promise<PushResult>;
}
