import { Plus } from 'lucide-react';
import { INVOICE_CURRENCY } from '@invoicely/shared';
import { Button } from '../../components/button';
import { DecimalInput } from '../../components/decimal-input';
import { FieldMessage } from '../../components/field-message';
import { FormField, fieldId } from '../../components/form-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { cn } from '../../components/utils';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import type { InvoiceSums } from '../../services/issued-invoices';
import type { VatTreatment } from '../../services/vat-treatments';
import { ProductPicker } from '../products/product-picker';
import { UnitSelect } from '../products/unit-select';
import { emptyLine, lineWithProduct, lineWithText, type InvoiceLineValues } from './invoice-values';
import { LINES_PATH, linePath, type InvoiceForm } from './use-invoice-form';

interface InvoiceLinesProps {
  readonly companyId: string;
  readonly form: InvoiceForm;
  /** What a line of an invoice may carry on its date. */
  readonly treatments: readonly VatTreatment[];
  /** The treatment a new line starts with: the one of the client (INV-226 К6). */
  readonly lineTreatment: string;
  /** Said under the lines, e.g. what the VAT of a client outside the EU is (К6). */
  readonly note?: string | undefined;
  /** The sums of the lines as the server worked them out, in the order of the lines; undefined before the first answer. */
  readonly sums: InvoiceSums | undefined;
}

// The columns of a line from 768 px (md) up, of 12, as the sketches draw them: the product or service 4, the quantity
// and the unit 1 each, the price and the VAT 2 each, the value and „Махни“ 1 each.
const ROW = 'grid gap-3 md:grid-cols-12 md:items-start';
const LINES_ERROR_ID = `${fieldId(LINES_PATH)}-error`;

// The lines of „Нова фактура“ (INV-219 К3, К8; INV-226 К9–К11, the approved sketches 3, 3а): on each row what is sold,
// typed or taken from „Продукти и услуги“, the quantity, the unit, the price of a unit, the VAT and the value. No code
// of a product; a new line is 1 „бр.“. The value of a line comes from the server (ADR-001 §5).
export function InvoiceLines({ companyId, form, treatments, lineTreatment, note, sums }: InvoiceLinesProps) {
  const { values, errors } = form;
  const linesError = errors[LINES_PATH];
  const sumsFit = sums !== undefined && sums.lines.length === values.lines.length;

  return (
    <div className="flex flex-col gap-4">
      {values.lines.length > 0 && (
        <div aria-hidden="true" className={cn(ROW, 'text-sm text-muted-foreground max-md:hidden')}>
          <span className="md:col-span-4">{t('invoices.line.product')}</span>
          <span className="text-right">{t('invoices.line.quantity')}</span>
          <span>{t('invoices.line.unit')}</span>
          <span className="text-right md:col-span-2">{t('invoices.line.unitPrice')}</span>
          <span className="md:col-span-2">{t('invoices.line.vat')}</span>
          <span className="text-right">{t('invoices.line.value')}</span>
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
          netCents={sumsFit ? sums.lines[index]?.netCents : undefined}
          onChange={(changes) => form.setLine(index, changes)}
          onRemove={() => form.removeLine(index)}
        />
      ))}
      {note !== undefined && values.lines.length > 0 && <p className="text-sm text-muted-foreground">{note}</p>}
      <div className="flex flex-col items-start gap-1.5">
        <Button
          id={fieldId(LINES_PATH)}
          type="button"
          variant="outline"
          size="sm"
          aria-describedby={linesError === undefined ? undefined : LINES_ERROR_ID}
          onClick={() => form.addLine(emptyLine(lineTreatment))}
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
  readonly netCents: number | undefined;
  readonly onChange: (changes: Partial<Omit<InvoiceLineValues, 'key'>>) => void;
  readonly onRemove: () => void;
}

function InvoiceLine({ companyId, index, line, treatments, errors, netCents, onChange, onRemove }: InvoiceLineProps) {
  const n = index + 1;
  return (
    <div role="group" aria-label={t('invoices.line.label', { n })} className={cn(ROW, 'border-t pt-4')}>
      <div className="md:col-span-4">
        <ProductPicker
          companyId={companyId}
          label={t('invoices.line.product')}
          name={linePath(index, 'description')}
          text={line.description}
          error={errors[linePath(index, 'description')] ?? errors[linePath(index, 'product')]}
          labelInHead
          onTextChange={(description) => onChange(lineWithText(line, description))}
          onPick={(product) => onChange(lineWithProduct(line, product))}
        />
      </div>
      <FormField name={linePath(index, 'quantity')} label={t('invoices.line.quantity')} error={errors[linePath(index, 'quantity')]} labelInHead>
        <DecimalInput value={line.quantity} onChange={(quantity) => onChange({ quantity })} />
      </FormField>
      <FormField name={linePath(index, 'unitCode')} label={t('invoices.line.unit')} error={errors[linePath(index, 'unitCode')]} labelInHead>
        <UnitSelect value={line.unitCode} onChange={(unitCode) => onChange({ unitCode })} />
      </FormField>
      <div className="md:col-span-2">
        <FormField name={linePath(index, 'unitPrice')} label={t('invoices.line.unitPrice')} error={errors[linePath(index, 'unitPrice')]} labelInHead>
          <DecimalInput value={line.unitPrice} onChange={(unitPrice) => onChange({ unitPrice })} placeholder={t('invoices.line.unitPricePlaceholder')} />
        </FormField>
      </div>
      <div className="md:col-span-2">
        <FormField name={linePath(index, 'vatTreatmentId')} label={t('invoices.line.vat')} error={errors[linePath(index, 'vatTreatmentId')]} labelInHead>
          <VatTreatmentSelect treatments={treatments} value={line.vatTreatmentId} onChange={(vatTreatmentId) => onChange({ vatTreatmentId })} />
        </FormField>
      </div>
      <div className="flex items-center justify-between gap-3 md:h-10 md:justify-end">
        <span className="text-sm text-muted-foreground md:hidden">{t('invoices.line.value')}</span>
        <span className="font-semibold whitespace-nowrap tabular-nums">{netCents === undefined ? t('invoices.noValue') : formatMoney(netCents, INVOICE_CURRENCY)}</span>
      </div>
      <div className="flex md:h-10 md:items-center md:justify-end">
        <Button type="button" variant="link" size="inline" aria-label={t('invoices.line.removeLabel', { n })} onClick={onRemove}>
          {t('invoices.line.remove')}
        </Button>
      </div>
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
