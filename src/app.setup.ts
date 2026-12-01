import { INestApplication, VersioningType } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';
import { json, urlencoded } from 'express';
import { Logger } from 'nestjs-pino';
import { AppConfigService } from './config/app-config.service';
import { rejectNullBytes } from './common/middleware/reject-null-bytes';
import { createValidationPipe } from './common/pipes/validation.pipe';
import { RedisIoAdapter } from './realtime/redis-io.adapter';

/** Shared by main.ts and e2e tests so tests exercise the real HTTP setup. */
export function configureApp(app: INestApplication): void {
  const config = app.get(AppConfigService);

  app.useLogger(app.get(Logger));
  app.getHttpAdapter().getInstance().set('trust proxy', config.get('TRUST_PROXY'));
  app.use(helmet());
  app.use(compression({ threshold: 1024 })); // ALB does not compress; JSON lists shrink ~5-10x
  app.use(json({ limit: config.get('BODY_LIMIT') }));
  app.use(urlencoded({ extended: false, limit: config.get('BODY_LIMIT') }));
  app.use(rejectNullBytes);
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.useWebSocketAdapter(new RedisIoAdapter(app, config.get('REDIS_URL'), config.corsOrigins));
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(createValidationPipe());
  app.enableShutdownHooks();

  if (config.get('SWAGGER_ENABLED')) SwaggerModule.setup('api/docs', app, createOpenApiDocument(app));
}

const API_DESCRIPTION = `Centralized backend for the Tijiarat marketplace (web, Android, iOS).

**Base URL** \`/api/v1\`. **Auth**: \`Authorization: Bearer <accessToken>\` (15 min); renew with \`POST /auth/refresh\` (refresh tokens rotate on every use; send one refresh at a time).
**Success** \`{ success: true, message, data, meta }\` - lists put pagination in \`meta\` (\`page\`, \`limit\` <= 50, \`total\`, \`totalPages\`; chat history uses \`nextCursor\`).
**Error** \`{ success: false, message, error: { code, details } }\` - branch on \`error.code\`, never on the message. Validation errors list \`details: [{ field, messages }]\`.
**Rate limits**: 429 \`RATE_LIMITED\`; auth endpoints are stricter. **Tracing**: every response carries \`X-Request-Id\` (send your own to correlate).
**Realtime**: Socket.IO namespace \`/ws\` (see docs/API.md). Staff endpoints live under \`/admin\` and need a moderator, admin or super admin role.`;

/** Shared by the live Swagger UI and scripts/export-openapi.ts so both describe exactly the same API. */
export function createOpenApiDocument(app: INestApplication) {
  return SwaggerModule.createDocument(app, new DocumentBuilder()
    .setTitle('Tijiarat API')
    .setDescription(API_DESCRIPTION)
    .setVersion('1.0')
    .addBearerAuth()
    .build());
}
