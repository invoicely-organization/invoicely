import { Link } from '@tanstack/react-router';
import { INVOICE_CURRENCY } from '@invoicely/shared';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import type { InvoiceSums } from '../../services/issued-invoices';

interface InvoiceTotalsProps {
  readonly companyId: string;
  /** The sums as the server worked them out; undefined before its first answer. */
  readonly sums: Pick<InvoiceSums, 'netCents' | 'vatCents' | 'grossCents' | 'vatBreakdown'> | undefined;
  /** The number the invoice will take; null while the sequence has no start number. */
  readonly nextNumber: string | null;
}

/** The name of a row of the VAT by rate: „ДДС 20%“; a supply without a rate is named by its treatment. */
export function vatRowLabel(row: InvoiceSums['vatBreakdown'][number]): string {
  return row.vatRateBp === null ? row.title : t('invoices.totals.vat', { rate: row.title });
}

// „Общо“ of „Нова фактура“ (INV-219 К3; the approved sketches): the sum to pay in large type, under it the number the
// invoice will take, the tax base and the VAT by rate. Every sum is the server's (ADR-001 §5).
export function InvoiceTotals({ companyId, sums, nextNumber }: InvoiceTotalsProps) {
  const money = (cents: number | undefined): string => (cents === undefined ? t('invoices.noValue') : formatMoney(cents, INVOICE_CURRENCY));
  return (
    <section aria-label={t('invoices.totals.label')} className="flex flex-col gap-2 rounded-xl bg-muted p-card md:ml-auto md:w-80">
      <p className="text-sm text-muted-foreground">{t('invoices.totals.label')}</p>
      <p className="text-display font-bold tracking-tight tabular-nums">{money(sums?.grossCents)}</p>
      {nextNumber === null && (
        <p className="text-sm">
          {t('invoices.startNumberMissing')}{' '}
          <Link to="/c/$companyId/numbering" params={{ companyId }} className="font-medium underline underline-offset-4">
            {t('invoices.numbering')}
          </Link>
        </p>
      )}
      {nextNumber !== null && <p className="text-sm text-muted-foreground">{t('invoices.totals.number', { number: nextNumber })}</p>}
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
