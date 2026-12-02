/* Writes docs/openapi.json from the real application (needs the database and Redis reachable, like the app itself).
 *   npm run docs:openapi
 */
import { NestFactory } from '@nestjs/core';
import { mkdirSync, writeFileSync } from 'fs';
import { AppModule } from '../src/app.module';
import { configureApp, createOpenApiDocument } from '../src/app.setup';

async function main() {
  const app = await NestFactory.create(AppModule, { logger: false });
  configureApp(app);
  await app.init();
  mkdirSync('docs', { recursive: true });
  const doc = createOpenApiDocument(app);
  writeFileSync('docs/openapi.json', JSON.stringify(doc, null, 2) + '\n');
  console.log(`docs/openapi.json written: ${Object.keys(doc.paths).length} paths`);
  await app.close();
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
