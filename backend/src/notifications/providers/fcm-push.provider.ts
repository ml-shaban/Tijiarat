import { Injectable, Logger } from '@nestjs/common';
import { createSign } from 'crypto';
import { AppConfigService } from '../../config/app-config.service';
import { PushMessage, PushProvider, PushResult } from './push.provider';

export interface ServiceAccount { project_id: string; client_email: string; private_key: string; token_uri?: string }
type Fetch = typeof fetch;

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const CONCURRENCY = 20;
const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

/** Parses FCM_SERVICE_ACCOUNT_JSON (raw JSON or base64 of it). Throws a clear error when unusable. */
export function parseServiceAccount(raw: string): ServiceAccount {
  const text = raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8');
  let j: Partial<ServiceAccount>;
  try { j = JSON.parse(text); } catch { throw new Error('FCM_SERVICE_ACCOUNT_JSON is neither JSON nor base64-encoded JSON'); }
  if (!j.project_id || !j.client_email || !j.private_key) throw new Error('FCM_SERVICE_ACCOUNT_JSON must contain project_id, client_email and private_key');
  return j as ServiceAccount;
}

/**
 * Firebase Cloud Messaging over the HTTP v1 API (covers Android, iOS via APNs and web) without the heavy firebase-admin SDK:
 * a service-account JWT is exchanged for an OAuth token (cached), then one request per device token.
 */
@Injectable()
export class FcmPushProvider implements PushProvider {
  private readonly logger = new Logger('FcmPush');
  private readonly account: ServiceAccount;
  private token: { value: string; expiresAt: number } | null = null;

  constructor(config: AppConfigService, private readonly http: Fetch = fetch) {
    this.account = parseServiceAccount(config.get('FCM_SERVICE_ACCOUNT_JSON') ?? '');
  }

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    if (!tokens.length) return { invalidTokens: [] };
    const access = await this.accessToken();
    const invalid: string[] = [];
    let transient = 0;
    for (let i = 0; i < tokens.length; i += CONCURRENCY) {
      await Promise.all(tokens.slice(i, i + CONCURRENCY).map(async (t) => {
        const outcome = await this.sendOne(access, t, message);
        if (outcome === 'invalid') invalid.push(t);
        else if (outcome === 'transient') transient++;
      }));
    }
    // Everything failed for a reason that may pass (outage, quota): throw so the queue retries. Partial failures are logged only,
    // because a retry would notify the devices that already got it.
    if (transient > 0 && transient + invalid.length === tokens.length && invalid.length < tokens.length) throw new Error(`FCM: ${transient} transient failure(s), nothing delivered`);
    if (transient) this.logger.warn(`FCM: ${transient} of ${tokens.length} sends failed transiently`);
    return { invalidTokens: invalid };
  }

  private async sendOne(access: string, token: string, m: PushMessage): Promise<'ok' | 'invalid' | 'transient'> {
    const res = await this.http(`https://fcm.googleapis.com/v1/projects/${this.account.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${access}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: { token, notification: { title: m.title, body: m.body }, data: m.data, android: { priority: 'HIGH' } } }),
    }).catch(() => null);
    if (!res) return 'transient';
    if (res.ok) return 'ok';
    const body = (await res.json().catch(() => ({}))) as { error?: { status?: string; details?: { errorCode?: string }[] } };
    const code = body.error?.details?.find((d) => d.errorCode)?.errorCode ?? body.error?.status;
    if (res.status === 404 || code === 'UNREGISTERED') return 'invalid';
    if (res.status === 400 && code === 'INVALID_ARGUMENT') return 'invalid'; // malformed / foreign-project token
    if (res.status === 401) this.token = null; // force a fresh OAuth token on the retry
    return 'transient';
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt - 60_000 > Date.now()) return this.token.value;
    const now = Math.floor(Date.now() / 1000);
    const uri = this.account.token_uri ?? 'https://oauth2.googleapis.com/token';
    const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ iss: this.account.client_email, scope: SCOPE, aud: uri, iat: now, exp: now + 3600 }))}`;
    const jwt = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(this.account.private_key).toString('base64url')}`;
    const res = await this.http(uri, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
    if (!res.ok) throw new Error(`FCM OAuth token request failed with HTTP ${res.status}`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: j.access_token, expiresAt: Date.now() + j.expires_in * 1000 };
    return j.access_token;
  }
}
