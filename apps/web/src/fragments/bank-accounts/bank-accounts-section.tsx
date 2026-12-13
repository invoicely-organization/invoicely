import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Badge } from '../../components/badge';
import { Button } from '../../components/button';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { lazyModal } from '../../components/lazy-modal';
import { Section, type SectionState } from '../../components/section';
import { toast } from '../../components/toast';
import { ApiError } from '../../helpers/api-error';
import { groupedIban, shortIban } from '../../helpers/iban';
import { t } from '../../i18n/t';
import { bankAccountKeys, useBankAccounts, type BankAccount } from '../../services/bank-accounts';
import { chartAccountKeys } from '../../services/chart-accounts';
import { removeBankAccount, updateBankAccount } from '../../services/generated';
import type { BankAccountModalProps } from './bank-account-form';

// The anchor of the section: the row „Банкови сметки“ of „Още“ (INV-109) leads to /c/{companyId}#bank-accounts; the
// section has no address of its own (INV-92 К18).
export const BANK_ACCOUNTS_ANCHOR = 'bank-accounts';

// The modal of a bank account with its form, asked at the first opening (ADR-001 §15).
const LazyBankAccountModal = lazyModal<BankAccountModalProps>(
  () => import('./bank-account-form').then((m) => m.BankAccountModal),
  () => t('bankAccountEdit.notOpened'),
);

interface BankAccountsSectionProps {
  readonly companyId: string;
}

// „Банкови сметки“ on the card of a company (INV-92 К1, К18, К20): the title with „Добави сметка“ on its right, then
// every account, the oldest first, with „Промени“, „Направи по подразбиране“ (not on the default) and „Махни“; the four
// states of ADR-001 §13. The list is white rows on the grey canvas, as the lists of „Екип“.
export function BankAccountsSection({ companyId }: BankAccountsSectionProps) {
  const accounts = useBankAccounts(companyId);
  // A refresh in the background that fails keeps the list already shown (ADR-001 §13): the error is for a first load.
  const state: SectionState =
    accounts.data === undefined
      ? accounts.isError
        ? { kind: 'error', text: t('companyCard.bankAccountsLoadError'), onRetry: () => void accounts.refetch() }
        : { kind: 'loading' }
      : accounts.data.items.length === 0
        ? { kind: 'empty', text: t('companyCard.noBankAccounts') }
        : { kind: 'data' };

  return (
    <Section id={BANK_ACCOUNTS_ANCHOR} title={t('companyCard.bankAccounts')} state={state} action={<BankAccountModalButton companyId={companyId} />}>
      <ul className="flex flex-col divide-y overflow-hidden rounded-3xl bg-card">
        {accounts.data?.items.map((account) => (
          <BankAccountRow key={account.id} companyId={companyId} account={account} />
        ))}
      </ul>
    </Section>
  );
}

interface AccountProps {
  readonly companyId: string;
  readonly account: BankAccount;
}

// One bank account (INV-92 К20): the IBAN in groups of four, under it the bank and the currency, muted, the chip „по
// подразбиране“ on the default, and the actions. The row of the lists of the app: white on the grey canvas (the list of
// „Екип“).
function BankAccountRow({ companyId, account }: AccountProps) {
  return (
    <li className="flex flex-wrap items-center gap-3 px-card py-4">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-mono font-semibold tabular-nums">{groupedIban(account.iban)}</span>
        <span className="truncate text-sm text-muted-foreground">
          {t('bankAccount.subtitle', { bankName: account.bankName, currency: account.currency })}
        </span>
      </div>
      {account.isDefault && <Badge variant="secondary">{t('bankAccount.isDefault')}</Badge>}
      <div className="flex flex-wrap items-center gap-3">
        <BankAccountModalButton companyId={companyId} account={account} />
        {!account.isDefault && <MakeDefaultButton companyId={companyId} account={account} />}
        <RemoveBankAccountButton companyId={companyId} account={account} />
      </div>
    </li>
  );
}

interface BankAccountModalButtonProps {
  readonly companyId: string;
  /** The account of the row; without it the button is „Добави сметка“ of the title. */
  readonly account?: BankAccount;
}

// „Добави сметка“ (INV-92 К18, К19): white with an outline, next to the title of the section, it opens „Нова банкова
// сметка“. „Промени“ on the row of an account (К20): the same modal, with the title „Банкова сметка“, where only „Банка“
// changes (К9).
function BankAccountModalButton({ companyId, account }: BankAccountModalButtonProps) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {account === undefined ? (
        <Button type="button" variant="outline" onClick={() => setOpen(true)}>
          {t('bankAccountEdit.add')}
        </Button>
      ) : (
        <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setOpen(true)}>
          {t('bankAccountEdit.edit')}
        </Button>
      )}
      <LazyBankAccountModal companyId={companyId} account={account} open={open} onOpenChange={setOpen} />
    </>
  );
}

// „Направи по подразбиране“ on an account that is not the default (INV-92 К6, К20, К21): PATCH with isDefault and the
// version the row shows; the api takes the default from the other account in the same transaction. A refusal (a
// colleague changed the account) is a notification, and the list is read again (ADR-001 §11).
function MakeDefaultButton({ companyId, account }: AccountProps) {
  const queryClient = useQueryClient();
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);

  async function makeDefault(): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    try {
      await updateBankAccount(companyId, account.id, { isDefault: true, version: account.version });
      toast(t('bankAccountDefault.done', { shortIban: shortIban(account.iban) }));
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t('bankAccountDefault.notDone'));
    } finally {
      await queryClient.invalidateQueries({ queryKey: bankAccountKeys.list(companyId) });
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <Button type="button" variant="link" size="sm" className="px-0" aria-busy={pending} onClick={() => void makeDefault()}>
      {t('bankAccountDefault.makeDefault')}
    </Button>
  );
}

// „Махни“ on an account (INV-92 К10, К20, К21): the question with „Махни“ and „Отказ“, then DELETE. The api removes the
// sub-account with it and, for the default, makes the oldest of the others the default; the list and the chart are
// read again. A refusal keeps the dialog open and is a notification (ADR-001 §11).
function RemoveBankAccountButton({ companyId, account }: AccountProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const short = shortIban(account.iban);

  async function remove(): Promise<void> {
    try {
      await removeBankAccount(companyId, account.id);
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t('bankAccountRemove.notRemoved'));
      throw error;
    }
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: bankAccountKeys.list(companyId) }),
      queryClient.invalidateQueries({ queryKey: chartAccountKeys.list(companyId) }),
    ]);
    toast(t('bankAccountRemove.removed', { shortIban: short }));
  }

  return (
    <>
      <Button type="button" variant="link" size="sm" className="px-0" onClick={() => setOpen(true)}>
        {t('bankAccountRemove.remove')}
      </Button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t('bankAccountRemove.question', { shortIban: short })}
        description={t('bankAccountRemove.consequence')}
        actionLabel={t('bankAccountRemove.remove')}
        cancelLabel={t('bankAccountRemove.cancel')}
        onConfirm={remove}
      />
    </>
  );
}
