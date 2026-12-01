import { validateEnv } from './env.validation';

const base = { DATABASE_URL: 'postgresql://u:p@localhost:5432/db', REDIS_URL: 'redis://localhost:6379',
  JWT_ACCESS_SECRET: 'x'.repeat(40),
  OTP_PEPPER: 'y'.repeat(20),
  S3_BUCKET: 'bucket',
  S3_ACCESS_KEY_ID: 'id',
  S3_SECRET_ACCESS_KEY: 'secret',
  S3_PUBLIC_BASE_URL: 'http://localhost:9100/bucket',
};

describe('validateEnv', () => {
  it('applies defaults', () => {
    const env = validateEnv(base);
    expect(env.PORT).toBe(3000);
    expect(env.NODE_ENV).toBe('development');
    expect(env.SWAGGER_ENABLED).toBe(true);
  });

  it('rejects missing DATABASE_URL', () => {
    expect(() => validateEnv({ REDIS_URL: base.REDIS_URL })).toThrow(/DATABASE_URL/);
  });

  it('rejects wildcard CORS in production', () => {
    expect(() => validateEnv({ ...base, NODE_ENV: 'production', CORS_ORIGINS: '*' })).toThrow(/CORS/);
  });

  it('rejects short JWT secret', () => {
    expect(() => validateEnv({ ...base, JWT_ACCESS_SECRET: 'short' })).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('rejects console SMS provider and placeholder secrets in production', () => {
    const p = { ...base, S3_PUBLIC_BASE_URL: 'https://cdn.example.com' };
    expect(() => validateEnv({ ...p, NODE_ENV: 'production' })).toThrow(/SMS_PROVIDER/);
    expect(() =>
      validateEnv({ ...p, NODE_ENV: 'production', JWT_ACCESS_SECRET: 'change-me-' + 'x'.repeat(30) }),
    ).toThrow(/placeholder/);
  });

  it('defaults push and email to the console providers, which production refuses', () => {
    const env = validateEnv(base);
    expect(env.PUSH_PROVIDER).toBe('console');
    expect(env.EMAIL_PROVIDER).toBe('console');
    expect(env.EMAIL_FROM).toContain('@');
  });
});

describe('validateEnv: production hardening and real providers', () => {
  const prod = { ...base, NODE_ENV: 'production', SMS_PROVIDER: 'sns', PUSH_PROVIDER: 'fcm', EMAIL_PROVIDER: 'ses', AWS_REGION: 'ap-south-1',
    S3_ACCESS_KEY_ID: 'AKIAEXAMPLE', S3_SECRET_ACCESS_KEY: 'realsecret', S3_PUBLIC_BASE_URL: 'https://cdn.example.com',
    FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: 'p', client_email: 'a@b.iam', private_key: 'k' }) };

  it('accepts a complete production configuration and turns Swagger off unless asked', () => {
    const env = validateEnv(prod);
    expect(env.SWAGGER_ENABLED).toBe(false);
    expect(validateEnv({ ...prod, SWAGGER_ENABLED: 'true' }).SWAGGER_ENABLED).toBe(true);
  });

  it('allows push to be explicitly disabled in production, but never the console provider', () => {
    expect(() => validateEnv({ ...prod, PUSH_PROVIDER: 'disabled', FCM_SERVICE_ACCOUNT_JSON: '' })).not.toThrow();
    expect(() => validateEnv({ ...prod, PUSH_PROVIDER: 'console' })).toThrow(/console/);
  });

  it('lets AWS deployments omit S3 keys and use the IAM role', () => {
    expect(() => validateEnv({ ...prod, S3_ACCESS_KEY_ID: '', S3_SECRET_ACCESS_KEY: '' })).not.toThrow();
  });

  it('accepts base64-encoded FCM credentials and treats empty optional values as unset', () => {
    const b64 = Buffer.from(prod.FCM_SERVICE_ACCOUNT_JSON).toString('base64');
    expect(() => validateEnv({ ...prod, FCM_SERVICE_ACCOUNT_JSON: b64, SMS_SENDER_ID: '' })).not.toThrow();
  });

  it.each([
    [{ AWS_REGION: '' }, /AWS_REGION/],
    [{ FCM_SERVICE_ACCOUNT_JSON: '' }, /FCM_SERVICE_ACCOUNT_JSON/],
    [{ FCM_SERVICE_ACCOUNT_JSON: '{"project_id":"p"}' }, /client_email/],
    [{ FCM_SERVICE_ACCOUNT_JSON: 'not json at all' }, /neither JSON/],
    [{ S3_ACCESS_KEY_ID: 'minioadmin' }, /MinIO/],
    [{ S3_PUBLIC_BASE_URL: 'http://cdn.example.com' }, /https/],
    [{ OTP_PEPPER: 'x'.repeat(40) }, /different secrets/],
    [{ SMS_SENDER_ID: 'way too long sender' }, /SMS_SENDER_ID/],
    [{ S3_SECRET_ACCESS_KEY: '' }, /both S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY/],
  ])('rejects %j', (override, message) => {
    expect(() => validateEnv({ ...prod, ...override })).toThrow(message);
  });
});
