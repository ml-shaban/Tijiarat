import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS_CLIENT } from './redis.constants';

/**
 * JSON cache over Redis. Only use for PUBLIC data (categories, locations, ...).
 * Never cache per-user/private data here without the user id in the key.
 */
@Injectable()
export class CacheService {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  async getOrSet<T>(key: string, ttlSeconds: number, loader: () => Promise<T>): Promise<T> {
    const hit = await this.redis.get(key);
    if (hit !== null) return JSON.parse(hit) as T;
    const value = await loader();
    await this.redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
    return value;
  }

  async del(...keys: string[]): Promise<void> {
    if (keys.length) await this.redis.del(...keys);
  }

  async delByPrefix(prefix: string): Promise<void> {
    const keys: string[] = [];
    for await (const batch of this.redis.scanStream({ match: `${prefix}*`, count: 200 })) keys.push(...(batch as string[]));
    await this.del(...keys);
  }
}
