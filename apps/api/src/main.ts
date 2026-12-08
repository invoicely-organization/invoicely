import 'reflect-metadata';
import type { Server } from 'node:http';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { type AppConfig, ConfigError, readConfig } from './common/config/index.js';
import { runMigrations } from './common/db/index.js';
import { ApiExceptionFilter } from './common/errors/index.js';
import { Jobs } from './common/jobs/index.js';

const KEEP_ALIVE_MS = 120_000;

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
  // ADR-002 §3, §8: every error leaves through one filter, in the error format of the contract.
  app.useGlobalFilters(new ApiExceptionFilter());
  // CORS allows only the web origin; on staging render.yaml gives it in WEB_ORIGIN, locally it is Vite of `pnpm dev`.
  // INV-220: the browser keeps the answer of the preflight for 10 minutes, so a request is not two requests each time.
  app.enableCors({ origin: [config.webOrigin], maxAge: 600 });
  // Node closes an idle keep-alive connection after 5 s; a proxy (Render) or client that reuses it just then gets a
  // reset ("fetch failed", a 502 at the proxy). Idle connections stay open longer than the proxy keeps them.
  const server: Server = app.getHttpServer();
  server.keepAliveTimeout = KEEP_ALIVE_MS;
  server.headersTimeout = KEEP_ALIVE_MS + 5_000;

  // INV-84: pg-boss starts before the api takes requests (a request may send a job). With JOBS_ENABLED this process
  // also takes the jobs (ADR-013 "В разработката"). A failure here stops the start, as a failed migration does.
  // app.init() first: the modules give the handlers of their queues in onModuleInit (app.listen would do it only later).
  await app.init();
  const jobs = app.get(Jobs);
  try {
    await jobs.start();
  } catch (error) {
    logger.error(`The background jobs did not start: ${error instanceof Error ? error.message : String(error)}`);
    await app.close();
    process.exitCode = 1;
    return;
  }

  // ADR-013 "Спиране без загуба": on the stop signal (Render sends SIGTERM at a deploy) the process takes no new
  // background job and waits for the running ones, then closes the HTTP server and the database connections and ends.
  let stopping = false;
  const stop = (signal: NodeJS.Signals): void => {
    if (stopping) return;
    stopping = true;
    logger.log(`${signal}: stopping`);
    void jobs
      .stop()
      .catch((error: unknown) => logger.error(`The background jobs did not stop cleanly: ${String(error)}`))
      .then(() => app.close())
      .catch((error: unknown) => {
        logger.error(`The api did not close cleanly: ${String(error)}`);
        process.exitCode = 1;
      });
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);

  const port = Number(process.env['PORT'] ?? 3000);
  await app.listen(port);
}

void bootstrap();
