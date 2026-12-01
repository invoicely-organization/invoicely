import { type DynamicModule, Module } from '@nestjs/common';

// The address of the web, without a trailing slash: the link of an invitation points to it (INV-85).
export const WEB_ORIGIN = Symbol('WEB_ORIGIN');

@Module({})
export class ConfigModule {
  static forRoot(webOrigin: string): DynamicModule {
    return {
      module: ConfigModule,
      global: true,
      providers: [{ provide: WEB_ORIGIN, useValue: webOrigin }],
      exports: [WEB_ORIGIN],
    };
  }
}
