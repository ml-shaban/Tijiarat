import { Logger } from '@nestjs/common';
import Redis from 'ioredis';

/** Runs `fn` on one API instance only (Redis lock); background tasks are disabled under NODE_ENV=test. */
export async function runLocked(redis: Redis, logger: Logger, nodeEnv: string, name: string, ttlSeconds: number, fn: () => Promise<unknown>): Promise<void> {
  if (nodeEnv === 'test') return;
  if (!(await redis.set(`lock:task:${name}`, '1', 'EX', ttlSeconds, 'NX'))) return;
  try {
    const result = await fn();
    if (result) logger.log(`${name}: ${result}`);
  } catch (err) {
    logger.error({ err }, `${name} failed`);
  }
}
