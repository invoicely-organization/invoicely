import { type DynamicModule, Module } from '@nestjs/common';
import { Clock } from './clock.js';
import { TestClockController } from './test-clock.controller.js';

// Infrastructure: the clock of the api, for every module. The test-only routes exist only in the test stack: the
// setting is read once at start from the environment (common/config), never from a request (INV-94 К11).
@Module({})
export class ClockModule {
  static forRoot(testStack: boolean): DynamicModule {
    return {
      module: ClockModule,
      global: true,
      controllers: testStack ? [TestClockController] : [],
      providers: [{ provide: Clock, useValue: new Clock(testStack) }],
      exports: [Clock],
    };
  }
}
