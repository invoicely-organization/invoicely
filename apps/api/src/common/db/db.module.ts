import { type DynamicModule, Module } from '@nestjs/common';
import { Database } from './database.js';

// Infrastructure: the database client of the api (ADR-002 "3. Модули", common/db), for every module.
@Module({})
export class DbModule {
  static forRoot(databaseUrl: string): DynamicModule {
    return {
      module: DbModule,
      global: true,
      providers: [{ provide: Database, useFactory: () => new Database(databaseUrl) }],
      exports: [Database],
    };
  }
}
