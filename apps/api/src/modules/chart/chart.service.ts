import { Injectable } from '@nestjs/common';
import type { ChartAccount } from '@invoicely/shared';
import { sofiaDate } from '@invoicely/domain/calendar';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, uuidV7 } from '../../common/db/index.js';
import * as repository from './chart.repository.js';

// The scenarios of module chart; the only writer of chart_accounts (ADR-011).
@Injectable()
export class ChartService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
  ) {}

  // The chart of a new company: every account of the template in force today, with its code, name, kind, code by НАП
  // and analytics (ADR-003 §9; ADR-012 §1). In the transaction that creates the company; without a template the
  // company is not created (INV-83 К11).
  async createForCompany(tx: CompanyTx): Promise<void> {
    const at = this.clock.now();
    const template = await repository.templateOn(tx, sofiaDate(at));
    if (template.length === 0) throw new Error('chart: chart_templates has no account in force today');
    const idOf = new Map(template.map((t) => [t.code, uuidV7(at.getTime())]));
    const accounts = template.map((t) => ({
      ...t,
      id: idOf.get(t.code) ?? uuidV7(at.getTime()),
      parentId: t.parentCode === null ? null : (idOf.get(t.parentCode) ?? null),
    }));
    await repository.insertAccounts(tx, accounts, at);
  }

  // GET /companies/{companyId}/chart-accounts: the accounts of the company by code; the guard checked the access.
  async list(user: AuthUser, companyId: string): Promise<{ items: ChartAccount[]; nextCursor: null }> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => ({
      items: await repository.listAccounts(tx),
      nextCursor: null,
    }));
  }
}
