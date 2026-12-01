import { randomUUID } from 'crypto';
import { IncomingMessage, ServerResponse } from 'http';
import { Module, RequestMethod } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { ResponseInterceptor } from './common/interceptors/response.interceptor';
import { AppConfigModule } from './config/config.module';
import { AppConfigService } from './config/app-config.service';
import { DatabaseModule } from './database/database.module';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { REDIS_CLIENT } from './redis/redis.constants';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import Redis from 'ioredis';
import { AuditModule } from './audit/audit.module';
import { CategoriesModule } from './categories/categories.module';
import { LocationsModule } from './locations/locations.module';
import { UsersModule } from './users/users.module';
import { QueueModule } from './queue/queue.module';
import { ChatModule } from './chat/chat.module';
import { RealtimeModule } from './realtime/realtime.module';
import { NotificationsModule } from './notifications/notifications.module';
import { ListingsModule } from './listings/listings.module';
import { SettingsModule } from './settings/settings.module';
import { UploadsModule } from './uploads/uploads.module';
import { HealthModule } from './health/health.module';
import { RedisModule } from './redis/redis.module';
import { SearchModule } from './search/search.module';
import { FavoritesModule } from './favorites/favorites.module';
import { BlocksModule } from './blocks/blocks.module';
import { ModerationModule } from './moderation/moderation.module';
import { ReportsModule } from './reports/reports.module';
import { ReviewsModule } from './reviews/reviews.module';
import { EventsModule } from './common/events/domain-events.service';

@Module({
  imports: [
    AppConfigModule,
    LoggerModule.forRootAsync({
      inject: [AppConfigService],
      useFactory: (config: AppConfigService) => ({
        // Express 5 route syntax (avoids the legacy '*' converter warning)
        forRoutes: [{ path: '{*splat}', method: RequestMethod.ALL }],
        pinoHttp: {
          // One id per request, echoed to the client so support can find the exact log lines. A caller-supplied id is only trusted if it is short and plain.
          genReqId: (req: IncomingMessage, res: ServerResponse) => {
            const given = req.headers['x-request-id'];
            const id = typeof given === 'string' && /^[A-Za-z0-9._-]{8,64}$/.test(given) ? given : randomUUID();
            res.setHeader('X-Request-Id', id);
            return id;
          },
          level: config.get('LOG_LEVEL'),
          transport: config.isProduction || config.get('NODE_ENV') === 'test'
            ? undefined
            : { target: 'pino-pretty', options: { singleLine: true } },
          autoLogging: { ignore: (req) => (req.url ?? '').includes('/health/') },
          redact: {
            paths: [
              'req.headers.authorization',
              'req.headers.cookie',
              'res.headers["set-cookie"]',
              'req.body.password',
              'req.body.otp',
              'req.body.refreshToken',
              '*.password',
              '*.otp',
              '*.accessToken',
              '*.refreshToken',
            ],
            censor: '[REDACTED]',
          },
        },
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [AppConfigService, REDIS_CLIENT],
      useFactory: (config: AppConfigService, redis: Redis) => ({
        throttlers: [{ ttl: config.get('THROTTLE_TTL_MS'), limit: config.get('THROTTLE_LIMIT') }],
        storage: new ThrottlerStorageRedisService(redis),
      }),
    }),
    DatabaseModule,
    RedisModule,
    AuditModule,
    SettingsModule,
    UploadsModule,
    AuthModule,
    UsersModule,
    CategoriesModule,
    LocationsModule,
    EventsModule,
    SearchModule,
    FavoritesModule,
    ListingsModule,
    ChatModule,
    RealtimeModule,
    NotificationsModule,
    BlocksModule,
    ModerationModule,
    ReviewsModule,
    ReportsModule,
    QueueModule,
    AdminModule,
    HealthModule,
  ],
  providers: [
    // Guard order matters: throttle -> authenticate -> authorize
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    { provide: APP_INTERCEPTOR, useClass: ResponseInterceptor },
  ],
})
export class AppModule {}
