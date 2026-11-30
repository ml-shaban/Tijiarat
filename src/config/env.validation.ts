import { z } from 'zod';

const optionalUrl = z.preprocess((v) => (v === '' ? undefined : v), z.string().url().optional());
const flag = (def: boolean) => z.enum(['true', 'false']).default(def ? 'true' : 'false').transform((v) => v === 'true');

const bool = z
  .enum(['true', 'false'])
  .default('true')
  .transform((v) => v === 'true');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z.string().default(''),
  SWAGGER_ENABLED: bool,
  BODY_LIMIT: z.string().default('100kb'),
  THROTTLE_TTL_MS: z.coerce.number().int().positive().default(60000),
  THROTTLE_LIMIT: z.coerce.number().int().positive().default(100),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().url(),

  JWT_ACCESS_SECRET: z.string().min(32, 'must be at least 32 characters'),
  OTP_PEPPER: z.string().min(16, 'must be at least 16 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).default(30),
  OTP_LENGTH: z.coerce.number().int().min(4).max(8).default(6),
  OTP_TTL_SECONDS: z.coerce.number().int().min(30).default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().min(1).default(5),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(0).default(60),
  OTP_MAX_SENDS_PER_HOUR: z.coerce.number().int().min(1).default(5),
  LOGIN_MAX_FAILURES: z.coerce.number().int().min(1).default(5),
  LOGIN_LOCKOUT_SECONDS: z.coerce.number().int().min(1).default(900),
  AUTH_THROTTLE_LIMIT: z.coerce.number().int().min(1).default(10),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  SMS_PROVIDER: z.enum(['console']).default('console'),
  PUSH_PROVIDER: z.enum(['console']).default('console'),
  EMAIL_PROVIDER: z.enum(['console']).default('console'),
  EMAIL_FROM: z.string().default('Tijiarat <no-reply@tijiarat.local>'),

  S3_ENDPOINT: optionalUrl, // leave unset for AWS S3; set for MinIO / other S3-compatible stores
  S3_PRESIGN_ENDPOINT: optionalUrl, // endpoint clients use for uploads (defaults to S3_ENDPOINT)
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().min(3),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: flag(false),
  S3_PUBLIC_BASE_URL: z.string().url(), // public base of processed media (CloudFront / bucket URL), no trailing slash
  S3_AUTO_CREATE_BUCKET: flag(false), // dev/test only
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const env = parsed.data;
  if (env.NODE_ENV === 'production') {
    const origins = env.CORS_ORIGINS.split(',').map((s) => s.trim());
    if (origins.includes('*')) {
      throw new Error('Invalid environment configuration: CORS_ORIGINS must not contain "*" in production');
    }
  }
  if (env.NODE_ENV === 'production') {
    if (/change-me/i.test(env.JWT_ACCESS_SECRET) || /change-me/i.test(env.OTP_PEPPER)) {
      throw new Error('Invalid environment configuration: placeholder secrets are not allowed in production');
    }
    if (env.S3_AUTO_CREATE_BUCKET) {
      throw new Error('Invalid environment configuration: S3_AUTO_CREATE_BUCKET must be false in production');
    }
    if (env.SMS_PROVIDER === 'console') {
      throw new Error('Invalid environment configuration: SMS_PROVIDER=console is not allowed in production');
    }
    if (env.PUSH_PROVIDER === 'console' || env.EMAIL_PROVIDER === 'console') {
      throw new Error('Invalid environment configuration: PUSH_PROVIDER/EMAIL_PROVIDER=console are not allowed in production');
    }
  }
  return env;
}
