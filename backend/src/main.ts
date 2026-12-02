import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { AppConfigService } from './config/app-config.service';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  configureApp(app);
  const config = app.get(AppConfigService);
  // Node's default keep-alive (5 s) is shorter than an AWS ALB's idle timeout (60 s): the ALB would reuse sockets Node already closed (502s).
  const server = app.getHttpServer();
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  if (config.isProduction && config.get('TRUST_PROXY') === 0) {
    new Logger('Bootstrap').warn('TRUST_PROXY=0 in production: every client will look like the load balancer (rate limits and IP logs break). Set it to the number of proxy hops, e.g. 1 behind an ALB.');
  }
  await app.listen(config.get('PORT'), '0.0.0.0');
}

bootstrap().catch((err) => {
  // eslint-disable-next-line no-console
  console.error('Fatal startup error:', err);
  process.exit(1);
});
