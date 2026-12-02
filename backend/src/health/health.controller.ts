import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import Redis from 'ioredis';
import { Public } from '../common/decorators/public.decorator';
import { ErrorCode } from '../common/constants/error-codes';
import { PrismaService } from '../database/prisma.service';
import { REDIS_CLIENT } from '../redis/redis.constants';

@ApiTags('Health')
@Public()
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
  ) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe (process is up)' })
  live() {
    return { status: 'ok', uptime: process.uptime() };
  }

  @Get('ready')
  @ApiOperation({ summary: 'Readiness probe (database and Redis reachable)' })
  async ready() {
    const [db, cache] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(() => 'up' as const, () => 'down' as const),
      this.redis.ping().then((r) => (r === 'PONG' ? ('up' as const) : ('down' as const)), () => 'down' as const),
    ]);
    const checks = { database: db, redis: cache };
    if (db === 'down' || cache === 'down') {
      throw new ServiceUnavailableException({
        message: 'Service not ready',
        code: ErrorCode.SERVICE_UNAVAILABLE,
        details: [checks],
      });
    }
    return { status: 'ok', checks };
  }
}
