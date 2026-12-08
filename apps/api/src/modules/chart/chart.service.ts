import { Injectable } from '@nestjs/common';
import type { ChartAccount, VatTreatment } from '@invoicely/shared';
import { sofiaDate } from '@invoicely/domain/calendar';
import { isVatRegisteredOn, type VatRegistration } from '@invoicely/domain/vat';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, uuidV7 } from '../../common/db/index.js';
import * as queries from './chart.queries.js';
import * as repository from './chart.repository.js';

// The VAT registration of the company of the transaction; null when the company is not there. chart (L0) may not use
// companies (ADR-011), so companies gives this reader when the modules are put together (useCompanyVatRegistration).
export type CompanyVatRegistrationReader = (tx: CompanyTx) => Promise<VatRegistration | null>;

// The scenarios of module chart; the only writer of chart_accounts (ADR-011).
@Injectable()
export class ChartService {
  private companyVatRegistration: CompanyVatRegistrationReader | null = null;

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
    const rows = template.map((t) => ({
      ...t,
      id: idOf.get(t.code) ?? uuidV7(at.getTime()),
      parentId: t.parentCode === null ? null : (idOf.get(t.parentCode) ?? null),
    }));
    await repository.insertAccounts(tx, rows, at);
  }

  // A sub-account of `parentCode` (INV-92: of 503 or 504 for a bank account): the next number under it (503.1, 503.2,
  // ...), the given name, and the kind, the code by НАП and the analytics of the parent (ADR-012 §1: "Нова подсметка
  // наследява кода и вида на родителя"). In the transaction of the caller: without the parent it throws, and the write
  // of the caller fails with it (INV-92 К12).
  async createSubaccount(tx: CompanyTx, parentCode: string, name: string): Promise<{ id: string; code: string }> {
    await repository.lockSubaccounts(tx, parentCode);
    const parent = await repository.findByCode(tx, parentCode);
    if (parent === null) throw new Error(`chart: the company has no account ${parentCode} for a sub-account`);
    const at = this.clock.now();
    const code = `${parentCode}.${String(await repository.nextSubaccountNumber(tx, parent.id))}`;
    const id = uuidV7(at.getTime());
    await repository.insertSubaccount(tx, { ...parent, newId: id, code, name, parentId: parent.id }, at);
    return { id, code };
  }

  // A new name of a sub-account (INV-92 К8: the bank of its bank account changed).
  async renameSubaccount(tx: CompanyTx, id: string, name: string): Promise<void> {
    await repository.renameAccount(tx, id, name, this.clock.now());
  }

  // The sub-account of a removed bank account goes with it (INV-92 К10). It has no entries in M1; an account with
  // entries is archived, never deleted (ADR-003 §9), which the bank tasks of M6 bring.
  async removeSubaccount(tx: CompanyTx, id: string): Promise<void> {
    if (!(await repository.deleteSubaccount(tx, id))) throw new Error('chart: no such sub-account to remove');
  }

  // GET /companies/{companyId}/chart-accounts (the chart of the company by code); the guard checked the access.
  async list(user: AuthUser, companyId: string): Promise<{ items: ChartAccount[]; nextCursor: null }> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => ({
      items: await repository.listAccounts(tx),
      nextCursor: null,
    }));
  }

  // Given by module companies, the owner of the VAT registration, in its onModuleInit.
  useCompanyVatRegistration(reader: CompanyVatRegistrationReader): void {
    this.companyVatRegistration = reader;
  }

  // GET /companies/{companyId}/vat-treatments (INV-119): the treatments a document of this kind may carry on this date
  // for this company, by whether it is registered for VAT that day; the guard checked the access.
  async listVatTreatments(
    user: AuthUser,
    companyId: string,
    query: Pick<queries.SalesTreatmentsFilter, 'documentKind' | 'date'>,
  ): Promise<{ items: VatTreatment[]; nextCursor: null }> {
    const reader = this.companyVatRegistration;
    if (reader === null) throw new Error('chart: module companies gave no reader of the VAT registration');
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      const registration = await reader(tx);
      if (registration === null) throw new Error('chart: the company of the transaction is not there');
      const versions = await queries.listSalesTreatments(tx, { ...query, vatRegistered: isVatRegisteredOn(registration, query.date) });
      return {
        items: versions.map((v) => ({
          id: v.id,
          code: v.code,
          title: v.title,
          vatRateBp: v.rateBp,
          legalBasis: v.legalBasis,
          requiresVatNumber: v.requiresVatNumber,
          viesKind: v.viesKind,
        })),
        nextCursor: null,
      };
    });
  }
}
