import { Module } from '@nestjs/common';
import { AuditJobs } from './audit.jobs.js';

@Module({ providers: [AuditJobs] })
export class AuditModule {}
