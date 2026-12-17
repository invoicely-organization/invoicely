import { type DynamicModule, Module } from '@nestjs/common';
import type { ScanConfig } from './config.js';

// The address of the web, without a trailing slash: the link of an invitation points to it.
export const WEB_ORIGIN = Symbol('WEB_ORIGIN');

// Who scans an uploaded expense (`ScanConfig`): module documents picks its scanner by it.
export const SCAN_CONFIG = Symbol('SCAN_CONFIG');

@Module({})
export class ConfigModule {
  static forRoot(webOrigin: string, scan: ScanConfig = { scanner: 'off' }): DynamicModule {
    return {
      module: ConfigModule,
      global: true,
      providers: [
        { provide: WEB_ORIGIN, useValue: webOrigin },
        { provide: SCAN_CONFIG, useValue: scan },
      ],
      exports: [WEB_ORIGIN, SCAN_CONFIG],
    };
  }
}
