import { INVOICE_CURRENCY } from '@invoicely/shared';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import type { InvoiceSums } from '../../services/issued-invoices';

interface InvoiceTotalsProps {
  /** The sums as the server worked them out; undefined before its first answer. */
  readonly sums: Pick<InvoiceSums, 'netCents' | 'vatCents' | 'grossCents' | 'vatBreakdown'> | undefined;
}

/**
 * The name of a row of the VAT by rate: „ДДС 20%“; a supply without VAT by its ground, „Без ДДС, чл. 21, ал. 2 ЗДДС“
 * (INV-226 К6), or by its treatment when it has none.
 */
export function vatRowLabel(row: InvoiceSums['vatBreakdown'][number]): string {
  if (row.vatRateBp !== null) return t('invoices.totals.vat', { rate: row.title });
  return row.legalBasis === null ? row.title : t('invoices.totals.noVat', { basis: row.legalBasis });
}

// „Общо“ of „Нова фактура“ (INV-219 К3; the approved sketches): the sum to pay in large type, the tax base and the VAT
// by rate. Every sum is the server's (ADR-001 §5). The number is in „Фактура №“ (INV-226), not here.
export function InvoiceTotals({ sums }: InvoiceTotalsProps) {
  const money = (cents: number | undefined): string => (cents === undefined ? t('invoices.noValue') : formatMoney(cents, INVOICE_CURRENCY));
  return (
    <section aria-label={t('invoices.totals.label')} className="flex flex-col gap-2 rounded-xl bg-muted p-card md:ml-auto md:w-80">
      <p className="text-sm text-muted-foreground">{t('invoices.totals.label')}</p>
      <p className="text-display font-bold tracking-tight tabular-nums">{money(sums?.grossCents)}</p>
      <dl className="flex flex-col gap-1 border-t pt-2 text-sm">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">{t('invoices.totals.net')}</dt>{' '}
          <dd className="tabular-nums">{money(sums?.netCents)}</dd>
        </div>
        {sums?.vatBreakdown.map((row) => (
          <div key={row.vatTreatmentId} className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{vatRowLabel(row)}</dt> <dd className="tabular-nums">{formatMoney(row.vatCents, INVOICE_CURRENCY)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
