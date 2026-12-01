import type { ReactNode } from 'react';
import { Badge } from '../../shared/ui/badge';
import type { BankAccount } from './bank-account-queries';
import { groupedIban } from './iban-text';
import { bankAccountTexts } from './texts';

interface BankAccountRowProps {
  readonly account: BankAccount;
  /** The actions of the row („Промени“, „Направи по подразбиране“, „Махни“), given by the screen. */
  readonly actions?: ReactNode;
}

// One bank account in a list (INV-92 К20): the IBAN in groups of four, under it the bank and the currency, muted, the
// chip „по подразбиране“ on the default, and the actions. The row of the lists of the app: white on the grey canvas
// (the list of „Екип“).
export function BankAccountRow({ account, actions }: BankAccountRowProps) {
  return (
    <li className="flex flex-wrap items-center gap-3 px-card py-4">
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-mono font-semibold tabular-nums">{groupedIban(account.iban)}</span>
        <span className="truncate text-sm text-muted-foreground">
          {bankAccountTexts.subtitle(account.bankName, account.currency)}
        </span>
      </div>
      {account.isDefault && <Badge variant="secondary">{bankAccountTexts.isDefault}</Badge>}
      {actions !== undefined && <div className="flex flex-wrap items-center gap-3">{actions}</div>}
    </li>
  );
}
