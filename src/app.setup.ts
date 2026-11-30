import { INestApplication, VersioningType } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { json, urlencoded } from 'express';
import { Logger } from 'nestjs-pino';
import { AppConfigService } from './config/app-config.service';
import { createValidationPipe } from './common/pipes/validation.pipe';
import { RedisIoAdapter } from './realtime/redis-io.adapter';

/** Shared by main.ts and e2e tests so tests exercise the real HTTP setup. */
export function configureApp(app: INestApplication): void {
  const config = app.get(AppConfigService);

  app.useLogger(app.get(Logger));
  app.getHttpAdapter().getInstance().set('trust proxy', config.get('TRUST_PROXY'));
  app.use(helmet());
  app.use(json({ limit: config.get('BODY_LIMIT') }));
  app.use(urlencoded({ extended: false, limit: config.get('BODY_LIMIT') }));
  app.enableCors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  });
  app.useWebSocketAdapter(new RedisIoAdapter(app, config.get('REDIS_URL'), config.corsOrigins));
  app.setGlobalPrefix('api');
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.useGlobalPipes(createValidationPipe());
  app.enableShutdownHooks();

  if (config.get('SWAGGER_ENABLED')) {
    const doc = new DocumentBuilder()
      .setTitle('Tijiarat API')
      .setDescription('Centralized backend for the Tijiarat marketplace (web, Android, iOS).')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, doc));
  }
}
