/* eslint-disable invoicely/no-bulgarian-text -- PROTOTYPE, throwaway: inline texts. */
// PROTOTYPE, throwaway: the small pieces the variants share (sums, an account, the lines of an entry).
import type { ReactNode } from 'react';
import { formatMoneyAmount } from '../../helpers/money';
import { cn } from '../../components/utils';
import { accountName, sum, type Line } from './data';

/** A sum in euro; a minus (red storno) in red. Zero as an empty cell when `blankZero`. */
export function Money({ cents, blankZero = false, className }: { readonly cents: number; readonly blankZero?: boolean; readonly className?: string }) {
  if (blankZero && cents === 0) return <span className={cn('text-muted-foreground', className)}>—</span>;
  return <span className={cn('whitespace-nowrap tabular-nums', cents < 0 && 'text-destructive', className)}>{formatMoneyAmount(cents)}</span>;
}

/** "602-01 Наем" with the code in front, the name muted; the analytic under it. */
export function AccountRef({ code, analytic, short = false }: { readonly code: string; readonly analytic?: string | undefined; readonly short?: boolean }) {
  return (
    <span className="min-w-0">
      <span className="font-semibold tabular-nums">{code}</span>
      {!short && <span className="ml-1.5 text-muted-foreground">{accountName(code)}</span>}
      {analytic !== undefined && <span className="block truncate text-xs text-muted-foreground">{analytic}</span>}
    </span>
  );
}

export function Panel({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  return <div className={cn('min-w-0 rounded-3xl bg-card p-3 md:p-4', className)}>{children}</div>;
}

/** The lines of an entry as two columns, Дебит and Кредит, each line with its account and sum (a T, not a table). */
export function EntryT({ lines, why = false }: { readonly lines: readonly Line[]; readonly why?: boolean }) {
  const side = (s: 'D' | 'K') => (
    <div className="min-w-0 flex-1">
      <p className="mb-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">{s === 'D' ? 'Дебит' : 'Кредит'}</p>
      <ul className="flex flex-col gap-1.5">
        {lines
          .filter((l) => l.side === s)
          .map((l, i) => (
            <li key={i} className="flex items-start justify-between gap-2 text-sm">
              <span className="min-w-0">
                <AccountRef code={l.account} analytic={l.analytic} />
                {why && l.why !== undefined && <span className="block text-xs text-primary-text">{l.why}</span>}
              </span>
              <Money cents={l.cents} />
            </li>
          ))}
      </ul>
    </div>
  );
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:gap-6">
      {side('D')}
      <div className="hidden w-px bg-border sm:block" />
      {side('K')}
    </div>
  );
}

/** „Дебит 1 200,00 = Кредит 1 200,00“, green when equal. */
export function BalanceCheck({ lines }: { readonly lines: readonly Line[] }) {
  const d = sum(lines, 'D');
  const k = sum(lines, 'K');
  return (
    <p className={cn('text-xs font-medium', d === k ? 'text-success' : 'text-destructive')}>
      Дебит <Money cents={d} /> {d === k ? '=' : '≠'} Кредит <Money cents={k} />
      {d !== k && <> · разлика <Money cents={d - k} /></>}
    </p>
  );
}
