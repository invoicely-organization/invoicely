// common/registry: the clients of the public registers (ADR-002 "3. Модули", ADR-011): so far VIES (INV-82).
// Infrastructure: it never imports a module.
import { type DynamicModule, Module } from '@nestjs/common';
import { ViesClient } from './vies.client.js';

export { ViesClient, VIES_TIMEOUT_MS } from './vies.client.js';
export type { ViesAnswer } from './vies.client.js';

@Module({})
export class RegistryModule {
  static forRoot(viesUrl: string): DynamicModule {
    return {
      module: RegistryModule,
      global: true,
      providers: [{ provide: ViesClient, useFactory: () => new ViesClient(viesUrl) }],
      exports: [ViesClient],
    };
  }
}
