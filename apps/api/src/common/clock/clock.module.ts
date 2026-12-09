import { Global, Module } from '@nestjs/common';
import { Clock } from './clock.js';

// Infrastructure: the clock of the api, for every module.
@Global()
@Module({ providers: [Clock], exports: [Clock] })
export class ClockModule {}
