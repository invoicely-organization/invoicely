import { Plus } from 'lucide-react';
import { INVOICE_CURRENCY } from '@invoicely/shared';
import { Button } from '../../components/button';
import { DecimalInput } from '../../components/decimal-input';
import { FieldMessage } from '../../components/field-message';
import { FormField, fieldId } from '../../components/form-field';
import { Input } from '../../components/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { cn } from '../../components/utils';
import { formatMoney } from '../../helpers/money';
import { unitShortName } from '../../helpers/units';
import { t } from '../../i18n/t';
import type { InvoiceSums } from '../../services/issued-invoices';
import type { VatTreatment } from '../../services/vat-treatments';
import { ProductPicker } from '../products/product-picker';
import { UnitSelect } from '../products/unit-select';
import { emptyLine, lineWithProduct, type InvoiceLineValues } from './invoice-values';
import { LINES_PATH, linePath, type InvoiceForm } from './use-invoice-form';

interface InvoiceLinesProps {
  readonly companyId: string;
  readonly form: InvoiceForm;
  /** What a line of an invoice may carry on its date; the first one is the choice of a new line. */
  readonly treatments: readonly VatTreatment[];
  /** The sums of the lines as the server worked them out, in the order of the lines; undefined before the first answer. */
  readonly sums: InvoiceSums | undefined;
}

// The columns of a line from 768 px (md) up, of 12: the product 3, the quantity, the price, the VAT and the value 2
// each, „Махни“ 1.
const ROW = 'grid gap-3 md:grid-cols-12 md:items-start';
const WIDE = 'md:col-span-3';
const NARROW = 'md:col-span-2';
const LINES_ERROR_ID = `${fieldId(LINES_PATH)}-error`;

// The lines of „Нова фактура“ (INV-219 К3, К8; the approved sketches): each is a product, a quantity, the price of a
// unit and the VAT; the product gives the description, the unit and the price. The value of a line comes from the
// server (ADR-001 §5). The description and the unit are details: collapsed they are one muted line under the row.
export function InvoiceLines({ companyId, form, treatments, sums }: InvoiceLinesProps) {
  const { values, errors, detailsOpen } = form;
  const defaultTreatment = treatments[0]?.id ?? '';
  const linesError = errors[LINES_PATH];
  const sumsFit = sums !== undefined && sums.lines.length === values.lines.length;

  return (
    <div className="flex flex-col gap-4">
      {values.lines.length > 0 && (
        <div aria-hidden="true" className={cn(ROW, 'text-sm text-muted-foreground max-md:hidden')}>
          <span className={WIDE}>{t('invoices.line.product')}</span>
          <span className={cn(NARROW, 'text-right')}>{t('invoices.line.quantity')}</span>
          <span className={cn(NARROW, 'text-right')}>{t('invoices.line.unitPrice')}</span>
          <span className={NARROW}>{t('invoices.line.vat')}</span>
          <span className={cn(NARROW, 'text-right')}>{t('invoices.line.value')}</span>
        </div>
      )}
      {values.lines.map((line, index) => (
        <InvoiceLine
          key={line.key}
          companyId={companyId}
          index={index}
          line={line}
          treatments={treatments}
          errors={errors}
          detailsOpen={detailsOpen}
          netCents={sumsFit ? sums.lines[index]?.netCents : undefined}
          onChange={(changes) => form.setLine(index, changes)}
          onRemove={() => form.removeLine(index)}
        />
      ))}
      <div className="flex flex-col items-start gap-1.5">
        <Button
          id={fieldId(LINES_PATH)}
          type="button"
          variant="outline"
          size="sm"
          aria-describedby={linesError === undefined ? undefined : LINES_ERROR_ID}
          onClick={() => form.addLine(emptyLine(defaultTreatment))}
        >
          <Plus aria-hidden="true" />
          {t('invoices.line.add')}
        </Button>
        {linesError !== undefined && <FieldMessage id={LINES_ERROR_ID}>{linesError}</FieldMessage>}
      </div>
    </div>
  );
}

interface InvoiceLineProps {
  readonly companyId: string;
  readonly index: number;
  readonly line: InvoiceLineValues;
  readonly treatments: readonly VatTreatment[];
  readonly errors: InvoiceForm['errors'];
  readonly detailsOpen: boolean;
  readonly netCents: number | undefined;
  readonly onChange: (changes: Partial<Omit<InvoiceLineValues, 'key'>>) => void;
  readonly onRemove: () => void;
}

function InvoiceLine({ companyId, index, line, treatments, errors, detailsOpen, netCents, onChange, onRemove }: InvoiceLineProps) {
  const n = index + 1;
  const hint = line.description.trim() === '' ? null : t('invoices.line.hint', { description: line.description, unit: unitShortName(line.unitCode) });
  return (
    <div role="group" aria-label={t('invoices.line.label', { n })} className="flex flex-col gap-2 border-t pt-4">
      <div className={ROW}>
        <div className={WIDE}>
          <ProductPicker
            companyId={companyId}
            label={t('invoices.line.product')}
            name={linePath(index, 'product')}
            value={line.product}
            error={errors[linePath(index, 'product')]}
            labelInHead
            onChange={(product) => onChange(lineWithProduct(line, product))}
          />
        </div>
        <div className={NARROW}>
          <FormField name={linePath(index, 'quantity')} label={t('invoices.line.quantity')} error={errors[linePath(index, 'quantity')]} labelInHead>
            <DecimalInput value={line.quantity} onChange={(quantity) => onChange({ quantity })} />
          </FormField>
        </div>
        <div className={NARROW}>
          <FormField name={linePath(index, 'unitPrice')} label={t('invoices.line.unitPrice')} error={errors[linePath(index, 'unitPrice')]} labelInHead>
            <DecimalInput value={line.unitPrice} onChange={(unitPrice) => onChange({ unitPrice })} />
          </FormField>
        </div>
        <div className={NARROW}>
          <FormField
            name={linePath(index, 'vatTreatmentId')}
            label={t('invoices.line.vat')}
            error={errors[linePath(index, 'vatTreatmentId')]}
            labelInHead
          >
            <VatTreatmentSelect treatments={treatments} value={line.vatTreatmentId} onChange={(vatTreatmentId) => onChange({ vatTreatmentId })} />
          </FormField>
        </div>
        <div className="flex items-center justify-between gap-3 md:col-span-2 md:h-10 md:justify-end">
          <span className="text-sm text-muted-foreground md:hidden">{t('invoices.line.value')}</span>
          <span className="font-semibold tabular-nums">{netCents === undefined ? t('invoices.noValue') : formatMoney(netCents, INVOICE_CURRENCY)}</span>
        </div>
        <div className="flex md:h-10 md:items-center md:justify-end">
          <Button type="button" variant="link" size="inline" aria-label={t('invoices.line.removeLabel', { n })} onClick={onRemove}>
            {t('invoices.line.remove')}
          </Button>
        </div>
      </div>
      {detailsOpen && (
        <div className={ROW}>
          <div className="md:col-span-8">
            <FormField name={linePath(index, 'description')} label={t('invoices.line.description')} error={errors[linePath(index, 'description')]}>
              <Input value={line.description} onChange={(event) => onChange({ description: event.target.value })} />
            </FormField>
          </div>
          <div className={NARROW}>
            <FormField name={linePath(index, 'unitCode')} label={t('invoices.line.unit')} error={errors[linePath(index, 'unitCode')]}>
              <UnitSelect value={line.unitCode} onChange={(unitCode) => onChange({ unitCode })} />
            </FormField>
          </div>
        </div>
      )}
      {!detailsOpen && hint !== null && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

interface VatTreatmentSelectProps {
  readonly treatments: readonly VatTreatment[];
  readonly value: string;
  readonly onChange: (id: string) => void;
  /** Given by FormField: the label points to the trigger, the error is tied to it (ADR-001 §16). */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

function VatTreatmentSelect({ treatments, value, onChange, ...field }: VatTreatmentSelectProps) {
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
