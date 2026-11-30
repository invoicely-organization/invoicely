import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { type AppConfig, ConfigError, readConfig } from './common/config/index.js';
import { runMigrations } from './common/db/index.js';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  let config: AppConfig;
  try {
    config = readConfig(process.env);
  } catch (error) {
    // ADR-002 "11. Правила за кода": a missing variable stops the process, and the log names it.
    logger.error(error instanceof ConfigError ? error.message : String(error));
    process.exitCode = 1;
    return;
  }

  // ADR-013 "В разработката": the migrations run before the api takes requests; a failed one stops the start.
  if (!(await runMigrations(config.migrationsDatabaseUrl, new Logger('Migrations')))) {
    process.exitCode = 1;
    return;
  }

  const app = await NestFactory.create(AppModule.forRoot(config));
  // ADR-002 "8. Конвенции на API": every route is under /api/v1; only the health checks are outside it.
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });
  // CORS allows only the web origin; on staging render.yaml gives it in WEB_ORIGIN, locally it is Vite of `pnpm dev`.
  app.enableCors({ origin: [process.env['WEB_ORIGIN'] ?? 'http://localhost:5173'] });
  const port = Number(process.env['PORT'] ?? 3000);
  await app.listen(port);
}

void bootstrap();
