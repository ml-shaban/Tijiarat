import { generateKeyPairSync } from 'crypto';
import { SnsSmsProvider } from '../../auth/sms/sns-sms.provider';
import { FcmPushProvider } from './fcm-push.provider';
import { SesEmailProvider } from './ses-email.provider';

const cfg = (v: Record<string, unknown>) => ({ get: (k: string) => v[k] }) as never;
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const account = JSON.stringify({ project_id: 'proj', client_email: 'svc@proj.iam.gserviceaccount.com', private_key: privateKey });

describe('SesEmailProvider', () => {
  it('sends a UTF-8 multipart email through SES', async () => {
    const send = jest.fn().mockResolvedValue({});
    await new SesEmailProvider(cfg({ EMAIL_FROM: 'Tijiarat <no-reply@t.pk>', SES_CONFIGURATION_SET: 'prod' }), { send } as never).send({ to: 'a@b.pk', subject: 'Hi', text: 't', html: '<b>t</b>' });
    expect(send.mock.calls[0][0].input).toMatchObject({ FromEmailAddress: 'Tijiarat <no-reply@t.pk>', Destination: { ToAddresses: ['a@b.pk'] }, ConfigurationSetName: 'prod', Content: { Simple: { Subject: { Data: 'Hi' } } } });
  });
  it('propagates failures so the queue retries', async () => {
    const send = jest.fn().mockRejectedValue(new Error('Throttling'));
    await expect(new SesEmailProvider(cfg({ EMAIL_FROM: 'x@y.pk' }), { send } as never).send({ to: 'a@b.pk', subject: 's', text: 't', html: 'h' })).rejects.toThrow('Throttling');
  });
});

describe('SnsSmsProvider', () => {
  it('publishes a transactional SMS with an optional sender id', async () => {
    const send = jest.fn().mockResolvedValue({});
    await new SnsSmsProvider(cfg({ SMS_SENDER_ID: 'Tijiarat' }), { send } as never).send('+923001234567', 'Code 123456');
    const input = send.mock.calls[0][0].input;
    expect(input).toMatchObject({ PhoneNumber: '+923001234567', Message: 'Code 123456' });
    expect(input.MessageAttributes['AWS.SNS.SMS.SMSType'].StringValue).toBe('Transactional');
    expect(input.MessageAttributes['AWS.SNS.SMS.SenderID'].StringValue).toBe('Tijiarat');
  });
  it('omits the sender id when not configured, and propagates errors', async () => {
    const send = jest.fn().mockRejectedValue(new Error('InvalidParameter'));
    const p = new SnsSmsProvider(cfg({}), { send } as never);
    await expect(p.send('+923001234567', 'x')).rejects.toThrow('InvalidParameter');
    expect(send.mock.calls[0][0].input.MessageAttributes['AWS.SNS.SMS.SenderID']).toBeUndefined();
  });
});

describe('FcmPushProvider', () => {
  const res = (status: number, body: unknown = {}) => ({ ok: status < 300, status, json: async () => body }) as Response;
  const make = (http: jest.Mock) => new FcmPushProvider(cfg({ FCM_SERVICE_ACCOUNT_JSON: account }), http as never);
  const msg = { title: 'T', body: 'B', data: { type: 'X' } };

  it('signs a JWT, caches the OAuth token and sends one request per device', async () => {
    const http = jest.fn<Promise<Response>, [string, RequestInit?]>(async (url) => (url.includes('oauth2') ? res(200, { access_token: 'tok', expires_in: 3600 }) : res(200)));
    const p = make(http as never);
    expect(await p.send(['a', 'b'], msg)).toEqual({ invalidTokens: [] });
    await p.send(['c'], msg);
    expect(http.mock.calls.filter(([u]) => String(u).includes('oauth2'))).toHaveLength(1);
    const sends = http.mock.calls.filter(([u]) => String(u).includes('fcm.googleapis.com')) as [string, RequestInit][];
    expect(sends).toHaveLength(3);
    expect(sends[0][0]).toBe('https://fcm.googleapis.com/v1/projects/proj/messages:send');
    expect((sends[0][1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer tok' });
    expect(JSON.parse((sends[0][1] as RequestInit).body as string).message).toMatchObject({ token: 'a', notification: { title: 'T', body: 'B' }, data: { type: 'X' } });
    const assertion = (http.mock.calls[0][1] as RequestInit).body as URLSearchParams;
    expect(assertion.get('assertion')!.split('.')).toHaveLength(3);
  });

  it('reports unregistered and malformed tokens as invalid', async () => {
    const http = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2')) return res(200, { access_token: 't', expires_in: 3600 });
      const token = JSON.parse(init!.body as string).message.token;
      if (token === 'dead') return res(404, { error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } });
      if (token === 'junk') return res(400, { error: { status: 'INVALID_ARGUMENT' } });
      return res(200);
    });
    expect((await make(http as never).send(['ok', 'dead', 'junk'], msg)).invalidTokens.sort()).toEqual(['dead', 'junk']);
  });

  it('throws (so the job retries) when nothing could be delivered because of a transient error', async () => {
    const http = jest.fn(async (url: string) => (url.includes('oauth2') ? res(200, { access_token: 't', expires_in: 3600 }) : res(503)));
    await expect(make(http as never).send(['a', 'b'], msg)).rejects.toThrow(/transient/);
  });

  it('does not throw on a partial transient failure (a retry would double-notify)', async () => {
    const http = jest.fn(async (url: string, init?: RequestInit) => {
      if (url.includes('oauth2')) return res(200, { access_token: 't', expires_in: 3600 });
      return JSON.parse(init!.body as string).message.token === 'a' ? res(200) : res(503);
    });
    await expect(make(http as never).send(['a', 'b'], msg)).resolves.toEqual({ invalidTokens: [] });
  });

  it('fails clearly when the OAuth exchange is rejected, and with no tokens does nothing', async () => {
    const http = jest.fn(async () => res(401));
    await expect(make(http as never).send(['a'], msg)).rejects.toThrow(/OAuth/);
    expect(await make(jest.fn()).send([], msg)).toEqual({ invalidTokens: [] });
  });
});
