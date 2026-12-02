import { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';

/** Socket.IO over Redis pub/sub: rooms and emits work across all API instances. */
export class RedisIoAdapter extends IoAdapter {
  private readonly pub: Redis;
  private readonly sub: Redis;

  constructor(app: INestApplicationContext, redisUrl: string, private readonly corsOrigins: string[]) {
    super(app);
    this.pub = new Redis(redisUrl, { maxRetriesPerRequest: null });
    this.sub = this.pub.duplicate();
  }

  // `any`: @nestjs/platform-socket.io pins its own socket.io copy, so the Server types are not interchangeable.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  createIOServer(port: number, options?: any): any {
    const server = super.createIOServer(port, {
      ...options,
      cors: { origin: this.corsOrigins, credentials: true },
      maxHttpBufferSize: 16 * 1024, // messages are short text; refuse anything bigger
    });
    server.adapter(createAdapter(this.pub, this.sub));
    return server;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async close(server: any): Promise<void> {
    await super.close(server);
    this.pub.disconnect();
    this.sub.disconnect();
  }
}
