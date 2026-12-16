import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import type { SalesDocument } from '../../services/sales-documents';
import type { VatTreatment } from '../../services/vat-treatments';
import { groundsOf, totalsRowsOf, type SalesSums } from './invoice-values';

// The parts the panel of a sales document shows for a draft and for an issued document alike: the choice of the VAT
// of a line, the rows of the sums and the grounds for a supply without VAT.

interface VatTreatmentSelectProps {
  readonly treatments: readonly VatTreatment[];
  readonly value: string;
  readonly onChange: (id: string) => void;
  /** Given by FormField: the label points to the trigger, the error is tied to it. */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

export function VatTreatmentSelect({ treatments, value, onChange, ...field }: VatTreatmentSelectProps) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger {...field}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {treatments.map((treatment) => (
          <SelectItem key={treatment.id} value={treatment.id}>
            {treatment.title}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** The rows of the sums above „За плащане“, inside a `dl`: a long name wraps, the sum stays on one line. */
export function TotalsRows({ sums, currency }: { readonly sums: SalesSums; readonly currency: string }) {
  return (
    <>
      {totalsRowsOf(sums).map((row) => (
        <div key={row.key} className="flex justify-between gap-3">
          <dt className="min-w-0 text-muted-foreground">{row.label}</dt> <dd className="shrink-0 tabular-nums">{formatMoney(row.cents, currency)}</dd>
        </div>
      ))}
    </>
  );
}

/** „Основание за неначисляване на ДДС: …“ for each ground the document carries no VAT by. */
export function Grounds({ vatBreakdown }: { readonly vatBreakdown: SalesDocument['vatBreakdown'] }) {
  return (
    <>
      {groundsOf(vatBreakdown).map((ground) => (
        <p key={ground} className="text-sm text-muted-foreground">
          {t('invoices.totals.ground', { basis: ground })}
        </p>
      ))}
    </>
  );
}

/** The sums of a document: the rows, „За плащане“ and the grounds. */
export function Totals({ document }: { readonly document: SalesDocument }) {
  const { totals, vatBreakdown, currency } = document;
  return (
    <div className="flex flex-col gap-2 rounded-xl bg-muted p-3">
      <dl className="flex flex-col gap-1 text-sm">
        <TotalsRows sums={{ vatCents: totals.vatCents, vatBreakdown }} currency={currency} />
        <div className="flex justify-between gap-3 border-t pt-1 text-base font-bold">
          <dt>{t('invoices.totals.label')}</dt> <dd className="tabular-nums">{formatMoney(totals.grossCents, currency)}</dd>
        </div>
      </dl>
      <Grounds vatBreakdown={vatBreakdown} />
    </div>
  );
}
