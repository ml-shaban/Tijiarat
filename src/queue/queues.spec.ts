import { redisConnection } from './queues';

describe('redisConnection', () => {
  it('parses a plain URL', () => {
    expect(redisConnection('redis://redis:6379/1')).toMatchObject({ host: 'redis', port: 6379, db: 1, password: undefined });
  });
  it('defaults the port and database', () => {
    expect(redisConnection('redis://localhost')).toMatchObject({ host: 'localhost', port: 6379, db: 0 });
  });
  it('decodes credentials and enables TLS for rediss://', () => {
    expect(redisConnection('rediss://user:p%40ss@cache.example.com:6380/2')).toMatchObject({ host: 'cache.example.com', port: 6380, db: 2, username: 'user', password: 'p@ss', tls: {} });
  });
});
