import { Injectable } from '@nestjs/common';
import {
  BANK_ACCOUNT_EXISTS_MESSAGE,
  BANK_ACCOUNT_FIELD_LOCKED_MESSAGE,
  type BankAccount,
  type BankAccountChanges,
  bgBankCodeOf,
  type NewBankAccount,
} from '@invoicely/shared';
import type { AuthUser } from '../../common/auth/index.js';
import { Clock } from '../../common/clock/index.js';
import { type CompanyTx, Database, uuidV7 } from '../../common/db/index.js';
import { AppError } from '../../common/errors/index.js';
import { withIdempotency } from '../../common/idempotency/index.js';
import { ChartService } from '../chart/index.js';
import * as repository from './bank-accounts.repository.js';

// The parent of the sub-account of a bank account (INV-92, the table "Подсметката"; ADR-003 §3): 503 „Разплащателна
// сметка в основна валута“ for euro, 504 „Разплащателна сметка във валута“ for any other currency.
function parentCodeOf(currency: string): string {
  return currency === 'EUR' ? '503' : '504';
}

// The name of the sub-account: the bank and the last 4 characters of the IBAN, „Банка ДСК …5678“ (INV-92 К5).
export function subaccountName(bankName: string, iban: string): string {
  return `${bankName} …${iban.slice(-4)}`;
}

function view(row: repository.BankAccountRow): BankAccount {
  return {
    id: row.id,
    iban: row.iban,
    bankCode: row.bankCode,
    bankName: row.bankName,
    currency: row.currency,
    isDefault: row.isDefault,
    chartAccountId: row.chartAccountId,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: { id: row.updatedById, fullName: row.updatedByName ?? '' },
  };
}

function notFound(): AppError {
  return new AppError({ code: 'NOT_FOUND', status: 404, message: 'Няма такава банкова сметка' });
}

// К7: the IBAN is already an account of the company: 409 (ADR-002 §8 "дубликат"), the message under the field IBAN.
function alreadyAdded(): AppError {
  return new AppError({
    code: 'BANK_ACCOUNT_EXISTS',
    status: 409,
    message: BANK_ACCOUNT_EXISTS_MESSAGE,
    details: { fields: [{ path: 'iban', code: 'BANK_ACCOUNT_EXISTS', message: BANK_ACCOUNT_EXISTS_MESSAGE }] },
  });
}

// The bank accounts of a company (INV-92; ADR-003 §3; ADR-002 §9): the only writer of bank_accounts (ADR-011). Each
// scenario is one transaction of the company (ADR-002 §5) with the sub-account the module chart makes, renames or
// removes in it: when that fails, nothing of the account is written (К12). Every write first waits for the one before
// it on the same company, so "по подразбиране" stays exactly one (К6).
@Injectable()
export class BankAccountsService {
  constructor(
    private readonly db: Database,
    private readonly clock: Clock,
    private readonly chart: ChartService,
  ) {}

  private inCompany<T>(user: AuthUser, companyId: string, work: (tx: CompanyTx) => Promise<T>): Promise<T> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => {
      await repository.enterWorkspaceOfCompany(tx);
      return work(tx);
    });
  }

  // GET /companies/{companyId}/bank-accounts: the oldest first; the guard checked the access (К15).
  async list(user: AuthUser, companyId: string): Promise<{ items: BankAccount[]; nextCursor: null }> {
    return this.db.withCompanyTx({ userId: user.id, companyId }, async (tx) => ({
      items: (await repository.listBankAccounts(tx)).map(view),
      nextCursor: null,
    }));
  }

  // POST /companies/{companyId}/bank-accounts with Idempotency-Key (ADR-002 §8): the account and its sub-account on 503
  // or 504 (К5). The IBAN once in the company (К7); the first account is the default (К4); the same key and body
  // return the first answer, so "Запиши" twice makes one account (К13).
  async create(user: AuthUser, companyId: string, input: NewBankAccount, key: string): Promise<unknown> {
    const at = this.clock.now();
    return this.inCompany(user, companyId, (tx) =>
      withIdempotency(tx, { key, action: `POST /companies/${companyId}/bank-accounts`, body: input, companyId, at }, 201, async () => {
        await repository.lockBankAccounts(tx);
        if ((await repository.findIdByIban(tx, input.iban)) !== null) throw alreadyAdded();
        const isDefault = !(await repository.hasBankAccounts(tx));
        const sub = await this.chart.createSubaccount(tx, parentCodeOf(input.currency), subaccountName(input.bankName, input.iban));
        const id = uuidV7(at.getTime());
        await repository.insertBankAccount(tx, {
          id,
          iban: input.iban,
          bankCode: bgBankCodeOf(input.iban),
          bankName: input.bankName,
          currency: input.currency,
          chartAccountId: sub.id,
          isDefault,
          at,
        });
        const row = await repository.findBankAccount(tx, id);
        if (row === null) throw notFound();
        return view(row);
      }),
    );
  }

  // PATCH /companies/{companyId}/bank-accounts/{bankAccountId} with the version the user saw (ADR-002 §8): a new name of
  // the bank, which renames the sub-account too (К8), and "по подразбиране", which leaves every other account (К6).
  // Another IBAN or currency is 422 (К9); another version is 409 VERSION_CONFLICT with the account as it is now and who
  // changed it when (К14).
  async update(user: AuthUser, companyId: string, id: string, change: BankAccountChanges): Promise<BankAccount> {
    const at = this.clock.now();
    return this.inCompany(user, companyId, async (tx) => {
      await repository.lockBankAccounts(tx);
      const before = await repository.findBankAccount(tx, id);
      if (before === null) throw notFound();
      if ((change.iban !== undefined && change.iban !== before.iban) || (change.currency !== undefined && change.currency !== before.currency)) {
        throw new AppError({ code: 'BANK_ACCOUNT_FIELD_LOCKED', status: 422, message: BANK_ACCOUNT_FIELD_LOCKED_MESSAGE });
      }
      if (before.version !== change.version) {
        throw new AppError({
          code: 'VERSION_CONFLICT',
          status: 409,
          message: 'Сметката е променена от друг. Твоите промени не са записани.',
          details: { current: view(before) },
        });
      }
      if (change.isDefault === true) await repository.clearDefaultExcept(tx, id, at);
      const updated = await repository.updateBankAccount(tx, {
        id,
        version: change.version,
        ...(change.bankName === undefined ? {} : { bankName: change.bankName }),
        ...(change.isDefault === undefined ? {} : { isDefault: change.isDefault }),
        at,
      });
      if (!updated) throw notFound();
      if (change.bankName !== undefined && change.bankName !== before.bankName) {
        await this.chart.renameSubaccount(tx, before.chartAccountId, subaccountName(change.bankName, before.iban));
      }
      const row = await repository.findBankAccount(tx, id);
      if (row === null) throw notFound();
      return view(row);
    });
  }

  // DELETE /companies/{companyId}/bank-accounts/{bankAccountId}: the account and its sub-account; when it was the
  // default, the oldest of the others becomes it (К10).
  async remove(user: AuthUser, companyId: string, id: string): Promise<void> {
    const at = this.clock.now();
    await this.inCompany(user, companyId, async (tx) => {
      await repository.lockBankAccounts(tx);
      const before = await repository.findBankAccount(tx, id);
      if (before === null) throw notFound();
      await repository.deleteBankAccount(tx, id);
      await this.chart.removeSubaccount(tx, before.chartAccountId);
      if (before.isDefault) await repository.makeOldestDefault(tx, at);
    });
  }
}
