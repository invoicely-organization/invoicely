import { formatMoney, formatMoneyAmount } from '../format';
import { cn } from '../ui/utils';

interface MoneyCellProps {
  /** The sum in integer cents, as the api gives it (ADR-001 §5). */
  readonly cents: number;
  readonly currency: string;
  /** The currency the header of the column names („Сума, €“): a sum in it is shown without the sign. */
  readonly columnCurrency?: string;
  readonly className?: string;
}

// INV-109 К2 (ADR-001 §5, §7): a sum in a list, through shared/format/money: on the right, with digits of one width.
// In a column whose header names the currency („Сума, €“) the sign is left out ("1 160,00"); a sum in another currency
// keeps its code ("1 000,00 USD").
export function MoneyCell({ cents, currency, columnCurrency, className }: MoneyCellProps) {
  const text = currency === columnCurrency ? formatMoneyAmount(cents) : formatMoney(cents, currency);
  return <span className={cn('block text-right whitespace-nowrap tabular-nums', className)}>{text}</span>;
}
