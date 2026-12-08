import { type DynamicModule, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { CompanyAccessInterceptor } from './company-access.interceptor.js';
import { Database } from './database.js';

// Infrastructure: the database client of the api (ADR-002 "3. Модули", common/db), for every module, and the
// interceptor that carries the access a route under /companies/{companyId} asks for to its transaction (INV-221).
@Module({})
export class DbModule {
  static forRoot(databaseUrl: string, poolMin: number): DynamicModule {
    return {
      module: DbModule,
      global: true,
      providers: [
        { provide: Database, useFactory: () => new Database(databaseUrl, poolMin) },
        { provide: APP_INTERCEPTOR, useClass: CompanyAccessInterceptor },
      ],
      exports: [Database],
    };
  }
}
