import { useRef, useState } from 'react';
import { InfoIcon, Plus, Trash2, TriangleAlertIcon } from 'lucide-react';
import { DOCUMENT_REASON_MAX_LENGTH, ORDER_REFERENCE_MAX_LENGTH, PAYMENT_METHODS } from '@invoicely/shared';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { Checkbox } from '../../components/checkbox';
import { CurrencySelect } from '../../components/currency-select';
import { DateInput } from '../../components/date-input';
import { DecimalInput } from '../../components/decimal-input';
import { FormField } from '../../components/form-field';
import { IconButton } from '../../components/icon-button';
import { Input } from '../../components/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { toast } from '../../components/toast';
import { ApiError } from '../../helpers/api-error';
import { formatDate, todaySofia } from '../../helpers/date';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import { productPriceIn, refreshProducts } from '../../services/products';
import { queryClient } from '../../services/query-client';
import { deleteDraft, issueDraft, salesDocumentKeys, type PaymentMethod, type SalesDocument } from '../../services/sales-documents';
import { useVatTreatments, type VatTreatment } from '../../services/vat-treatments';
import { ProductPicker } from '../products/product-picker';
import { UnitSelect } from '../products/unit-select';
import { DraftCounterparty } from './draft-counterparty';
import { Totals, VatTreatmentSelect } from './invoice-fields';
import {
  issuedToast,
  lineWithPrice,
  lineWithProduct,
  lineWithProductPrice,
  lineWithText,
  needsConvertedPrice,
  productPriceNoteText,
  rateChoicesOf,
  treatmentsFor,
  withCarried,
  type DraftLineValues,
  type RateChoice,
} from './invoice-values';
import { useDraft, type Draft } from './use-draft';

interface DraftFormProps {
  readonly companyId: string;
  /** The draft as it is when the form opens; after that the form holds it. */
  readonly document: SalesDocument;
  /** After „Изтрий“: the form closes for the register. */
  readonly onDeleted: () => void;
}

// The form of a draft, in the place of the register and the panel: who it is for, its lines, the dates and the
// payment in one row that opens, the sums, what remains before „Издай“, „Издай“ and „Изтрий“. It keeps itself as it is
// typed (use-draft.ts); the sums, the value of a line, the warnings and what remains are the answer of the api to the
// last change. „Издай“ is off while something remains; after it the document is not a draft, and the panel shows it.
export function DraftForm({ companyId, document, onDeleted }: DraftFormProps) {
  const draft = useDraft(companyId, document);
  const { values, saved } = draft;
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [busy, setBusy] = useState<'issue' | 'delete' | null>(null);
  // One Idempotency-Key for „Издай“ of one version of the draft: a second click issues nothing twice.
  const issueKeys = useRef(new Map<number, string>());
  // The VAT of a line is chosen among the treatments of the day of the tax event, for the kind of the counterparty.
  const treatments = useVatTreatments(companyId, saved.kind, saved.taxEventDate);
  const isNote = saved.kind === 'credit_note' || saved.kind === 'debit_note';
  const all = treatments.data?.items ?? [];
  const offered = treatmentsFor(all, saved.counterpartyType);
  const startsWith = offered.find((treatment) => saved.counterpartyType !== null && treatment.startsFor.includes(saved.counterpartyType)) ?? offered[0];
  const newLineVat = values.lines[values.lines.length - 1]?.vatTreatmentId ?? startsWith?.id;
  // A note to an invoice in another currency: the rate of its invoice, or the one for the date of the note.
  const rateChoices = rateChoicesOf(saved);

  async function issue(): Promise<void> {
    setBusy('issue');
    try {
      const kept = await draft.flush();
      if (kept === null || kept.problems.length > 0) return;
      const key = issueKeys.current.get(kept.version) ?? crypto.randomUUID();
      issueKeys.current.set(kept.version, key);
      const issued = await issueDraft(companyId, kept.id, kept.version, key);
      draft.stop();
      // The lines typed by hand are products now.
      void refreshProducts(queryClient, companyId);
      toast.success(issuedToast(issued));
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t('invoices.issueFailed'));
      // The draft is not what the form thought: changed by a colleague (the answer carries theirs), or issued
      // meanwhile (it is read again and the panel shows the document).
      const current = error instanceof ApiError ? error.details['current'] : undefined;
      if (typeof current === 'object' && current !== null) draft.adopt(current as SalesDocument);
      else if (error instanceof ApiError) void queryClient.invalidateQueries({ queryKey: salesDocumentKeys.one(companyId, saved.id) });
    } finally {
      setBusy(null);
    }
  }

  async function remove(): Promise<void> {
    setBusy('delete');
    try {
      await draft.flush();
      await deleteDraft(companyId, saved.id);
      draft.stop();
      onDeleted();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : t('invoices.deleteFailed'));
      setBusy(null);
    }
  }

  const summary = [
    t('invoices.summary.date', { date: values.issueDate === null ? t('invoices.details.noDate') : formatDate(values.issueDate) }),
    t(`invoices.payment.${values.paymentMethod}`),
    values.dueDate === null ? t('invoices.details.noDue') : t('invoices.summary.due', { date: formatDate(values.dueDate) }),
    values.currency,
  ].join(t('sales.panel.separator'));

  return (
    <div className="flex flex-col gap-4">
      {draft.changedMeanwhile && (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription>{t('invoices.changedMeanwhile')}</AlertDescription>
        </Alert>
      )}
      <DraftCounterparty companyId={companyId} counterpartyId={values.counterpartyId} party={saved.counterpartyId === values.counterpartyId ? saved.counterparty : null} onChoose={draft.setCounterparty} fixed={isNote} />
      {/* The VAT of written lines moved with the counterparty, and the sums with it: it stays until the person has seen it. */}
      {draft.vatNotices.length > 0 && (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription>
            {draft.vatNotices.map((notice) => (
              <p key={notice.key} className="wrap-break-word">
                {notice.text}
              </p>
            ))}
            <Button type="button" size="sm" variant="outline" className="mt-2" onClick={draft.seeVatNotices}>
              {t('invoices.vatMoved.seen')}
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {isNote && (
        <FormField name="reason" label={t('invoices.field.reason')} error={saved.problems.find((problem) => problem.field === 'reason')?.text}>
          <Input type="text" autoComplete="off" maxLength={DOCUMENT_REASON_MAX_LENGTH} value={values.reason} onChange={(event) => draft.change({ reason: event.target.value })} />
        </FormField>
      )}

      <div className="flex flex-col gap-4">
        {values.lines.map((line, index) => (
          <Line
            key={line.key}
            companyId={companyId}
            index={index}
            line={line}
            treatments={withCarried(offered, all, line.vatTreatmentId)}
            netCents={saved.lines[index]?.netCents}
            vatMoved={draft.vatNotices.find((notice) => notice.key === line.key)?.mark}
            currency={saved.currency}
            draftCurrency={values.currency}
            rateDate={values.taxEventDate ?? values.issueDate ?? todaySofia()}
            onChange={(next) => draft.changeLine(index, next)}
            onUpdate={(update) => draft.updateLine(line.key, update)}
            onRemove={() => draft.removeLine(index)}
          />
        ))}
        <Button type="button" variant="outline" size="sm" className="self-start" disabled={newLineVat === undefined} onClick={() => newLineVat !== undefined && draft.addLine(newLineVat)}>
          <Plus aria-hidden="true" />
          {t('invoices.line.add')}
        </Button>
      </div>

      <div className="flex flex-col gap-3 rounded-xl bg-secondary p-3">
        <button
          type="button"
          aria-expanded={detailsOpen}
          className="flex w-full items-baseline justify-between gap-3 rounded-xs text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          onClick={() => setDetailsOpen(!detailsOpen)}
        >
          <span className="min-w-0 text-muted-foreground wrap-break-word">{summary}</span>
          <span className="shrink-0 font-medium underline decoration-border decoration-2 underline-offset-4">{t(detailsOpen ? 'invoices.hide' : 'invoices.change')}</span>
        </button>
        {detailsOpen && <Details draft={draft} />}
      </div>

      {/* The warning of a gap is beside the number, where the person takes the gap or leaves it. */}
      {saved.warnings
        .filter((warning) => warning.code !== 'NUMBER_FILLS_GAP')
        .map((warning) => (
          <Alert key={warning.code} variant="warning">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertDescription>{warning.message}</AlertDescription>
          </Alert>
        ))}

      {rateChoices !== null && (
        <FormField name="rateBasis" label={t('invoices.field.rate')}>
          <RateSelect choices={rateChoices} value={values.rateBasis} onChange={(rateBasis) => draft.change({ rateBasis })} />
        </FormField>
      )}
      <Totals document={saved} />

      {saved.problems.length > 0 && (
        <div className="text-sm text-warning">
          <p className="font-semibold">{t('invoices.remains')}</p>
          <ul aria-label={t('invoices.remains')} className="list-disc pl-5">
            {saved.problems.map((problem, index) => (
              <li key={index} className="wrap-break-word">
                {problem.text}
              </li>
            ))}
          </ul>
        </div>
      )}
      {draft.failed !== null && (
        <p role="alert" className="text-sm text-destructive">
          {draft.failed}
        </p>
      )}

      <div className="flex items-center gap-2">
        <Button type="button" className="flex-1" disabled={saved.problems.length > 0 || busy !== null} aria-busy={busy === 'issue'} onClick={() => void issue()}>
          {t('invoices.issue')}
        </Button>
        <Button type="button" variant="ghost" disabled={busy !== null} aria-busy={busy === 'delete'} onClick={() => void remove()}>
          {t('invoices.delete')}
        </Button>
      </div>
      <p aria-live="polite" className="text-xs text-muted-foreground">
        {t(draft.unsaved ? 'invoices.keeping' : 'invoices.kept')}
      </p>
    </div>
  );
}

interface LineProps {
  readonly companyId: string;
  readonly index: number;
  readonly line: DraftLineValues;
  readonly treatments: readonly VatTreatment[];
  /** The value of the line as the api worked it out at the last change. */
  readonly netCents: number | undefined;
  /** The api moved the VAT of the line after a new counterparty and the person has not seen it yet: „Сменено от „…““. */
  readonly vatMoved: string | undefined;
  /** The currency of the document as the api keeps it: the one the value is in. */
  readonly currency: string;
  /** The currency of the document as the form holds it: a product's price is taken in it, turned when it is in another. */
  readonly draftCurrency: string;
  /** The day whose rates of the ECB turn the price of a product in another currency: the date of the tax event. */
  readonly rateDate: string;
  readonly onChange: (line: DraftLineValues) => void;
  /** Changes the line as it is when an answer comes (the price of a product turned by the api). */
  readonly onUpdate: (update: (line: DraftLineValues) => DraftLineValues) => void;
  readonly onRemove: () => void;
}

// A line: what is sold (a product of the company fills the name, the unit and the price in the currency of the
// document; a text typed becomes a product at „Издай“ unless the box is cleared), the quantity, the unit and the
// price, the VAT and the value.
function Line({ companyId, index, line, treatments, netCents, vatMoved, currency, draftCurrency, rateDate, onChange, onUpdate, onRemove }: LineProps) {
  const n = index + 1;
  const priceNote = productPriceNoteText(line.productPriceNote, draftCurrency);
  function pick(product: Parameters<typeof lineWithProduct>[1]): void {
    onChange(lineWithProduct(line, product, draftCurrency));
    if (!needsConvertedPrice(product, draftCurrency)) return;
    const asked = { currency: draftCurrency, date: rateDate };
    productPriceIn(companyId, product.id, asked.currency, asked.date).then(
      (answer) => onUpdate((now) => lineWithProductPrice(now, product, answer, asked)),
      () => onUpdate((now) => lineWithProductPrice(now, product, null, asked)),
    );
  }
  const path = (field: string): string => `lines.${String(index)}.${field}`;
  return (
    <div role="group" aria-label={t('invoices.line.label', { n })} className="flex flex-col gap-2 border-t pt-4 first:border-0 first:pt-0">
      <div className="flex items-end gap-1">
        <div className="min-w-0 flex-1">
          <ProductPicker
            companyId={companyId}
            label={t('invoices.line.product')}
            name={path('description')}
            text={line.description}
            onTextChange={(description) => onChange(lineWithText(line, description))}
            onPick={pick}
          />
        </div>
        <IconButton label={t('invoices.line.removeLabel', { n })} icon={Trash2} onClick={onRemove} />
      </div>
      {/* Twelfths, so the three fit a phone: the quantity 3, the unit 4 („кВтч“ with its arrow), the price 5. */}
      <div className="grid grid-cols-12 gap-2 *:min-w-0">
        <div className="col-span-3">
          <FormField name={path('quantity')} label={t('invoices.line.quantityShort')}>
            <DecimalInput value={line.quantity} onChange={(quantity) => onChange({ ...line, quantity })} />
          </FormField>
        </div>
        <div className="col-span-4">
          <FormField name={path('unitCode')} label={t('invoices.line.unit')}>
            <UnitSelect value={line.unitCode} onChange={(unitCode) => onChange({ ...line, unitCode })} />
          </FormField>
        </div>
        <div className="col-span-5">
          <FormField name={path('unitPrice')} label={t('invoices.line.unitPrice')}>
            <DecimalInput value={line.unitPrice} onChange={(unitPrice) => onChange(lineWithPrice(line, unitPrice))} placeholder={t('invoices.line.unitPricePlaceholder')} />
          </FormField>
        </div>
      </div>
      {priceNote !== null && (
        <p className={`flex items-start gap-1.5 text-sm ${line.productPriceNote?.kind === 'converted' ? 'text-muted-foreground' : 'text-warning'}`}>
          {line.productPriceNote?.kind === 'converted' ? <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> : <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
          <span className="min-w-0 wrap-break-word">{priceNote}</span>
        </p>
      )}
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <FormField name={path('vatTreatmentId')} label={t('invoices.line.vat')}>
            <VatTreatmentSelect treatments={treatments} value={line.vatTreatmentId} onChange={(vatTreatmentId) => onChange({ ...line, vatTreatmentId })} />
          </FormField>
        </div>
        <p className="flex h-10 shrink-0 items-center font-semibold whitespace-nowrap tabular-nums">
          <span className="sr-only">{t('invoices.line.value')} </span>
          {netCents === undefined ? t('invoices.noValue') : formatMoney(netCents, currency)}
        </p>
      </div>
      {vatMoved !== undefined && (
        <p className="flex items-start gap-1.5 text-sm text-warning">
          <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 wrap-break-word">{vatMoved}</span>
        </p>
      )}
      {line.productId === null && (
        <Checkbox
          className="text-sm"
          label={t('invoices.line.saveAsProduct')}
          checked={line.saveAsProduct}
          onChange={(event) => onChange({ ...line, saveAsProduct: event.target.checked })}
        />
      )}
    </div>
  );
}

// What the row „Дата … · По банка · падеж … · EUR“ opens: the two dates, how it is paid and by when, the currency
// (the euro or one the ECB publishes a rate for), the number and the number of the order of the customer.
function Details({ draft }: { readonly draft: Draft }) {
  const { values, saved } = draft;
  const problem = (field: string): string | undefined => saved.problems.find((p) => p.field === field)?.text;
  // A note is in the currency of its invoice: the api refuses another one.
  const isNote = saved.kind === 'credit_note' || saved.kind === 'debit_note';
  return (
    // Two columns where the form is wide enough for two dates side by side, one on a phone.
    <div className="@container">
      <div className="grid grid-cols-1 gap-3 *:min-w-0 @sm:grid-cols-2">
        <FormField name="issueDate" label={t('invoices.field.issueDate')} error={problem('issueDate')}>
          <DateInput value={values.issueDate} onChange={(issueDate) => draft.change({ issueDate })} />
        </FormField>
        <FormField name="taxEventDate" label={t('invoices.field.taxEventDateShort')} error={problem('taxEventDate')}>
          <DateInput value={values.taxEventDate} onChange={(taxEventDate) => draft.change({ taxEventDate })} />
        </FormField>
        <FormField name="paymentMethod" label={t('invoices.field.paymentMethod')}>
          <PaymentMethodSelect value={values.paymentMethod} onChange={(paymentMethod) => draft.change({ paymentMethod })} />
        </FormField>
        <FormField name="dueDate" label={t('invoices.field.dueDate')} error={problem('dueDate')}>
          <DateInput value={values.dueDate} onChange={(dueDate) => draft.change({ dueDate })} />
        </FormField>
        <FormField name="currency" label={t('invoices.field.currency')} error={problem('currency')}>
          <CurrencySelect value={values.currency} onChange={(currency) => draft.change({ currency })} disabled={isNote} />
        </FormField>
        <FormField name="number" label={t('invoices.field.numberShort')} error={draft.numberError ?? undefined}>
          <Input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            className="tabular-nums"
            value={draft.numberText}
            onChange={(event) => draft.setNumber(event.target.value)}
            onBlur={draft.commitNumber}
          />
        </FormField>
        {draft.gap !== null && (
          <Alert variant="warning" className="@sm:col-span-2">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertDescription>
              <p className="wrap-break-word">{draft.gap.message}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={draft.takeGap}>
                  {t('invoices.number.takeGap')}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={draft.keepNumber}>
                  {t('invoices.number.keep', { number: saved.number })}
                </Button>
              </div>
            </AlertDescription>
          </Alert>
        )}
        {saved.startsSequence && <p className="text-sm text-muted-foreground @sm:col-span-2">{t('invoices.number.first')}</p>}
        <div className="@sm:col-span-2">
          <FormField name="orderReference" label={t('invoices.field.orderReference')}>
            <Input
              type="text"
              autoComplete="off"
              maxLength={ORDER_REFERENCE_MAX_LENGTH}
              value={values.orderReference}
              onChange={(event) => draft.change({ orderReference: event.target.value })}
            />
          </FormField>
        </div>
      </div>
    </div>
  );
}

interface RateSelectProps {
  readonly choices: readonly RateChoice[];
  readonly value: RateChoice['value'];
  readonly onChange: (value: RateChoice['value']) => void;
  /** Given by FormField: the label points to the trigger, the error is tied to it. */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

// „Курс“ of a note to an invoice in another currency: the sums in euro under it follow the choice.
function RateSelect({ choices, value, onChange, ...field }: RateSelectProps) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const choice = choices.find((one) => one.value === next);
        if (choice !== undefined) onChange(choice.value);
      }}
    >
      {/* The choice names the rate of the invoice and its day: on a phone it takes a second line, it is not cut. */}
      <SelectTrigger {...field} wrap>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {choices.map((choice) => (
          <SelectItem key={choice.value} value={choice.value}>
            {choice.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface PaymentMethodSelectProps {
  readonly value: PaymentMethod;
  readonly onChange: (value: PaymentMethod) => void;
  /** Given by FormField: the label points to the trigger, the error is tied to it. */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

function PaymentMethodSelect({ value, onChange, ...field }: PaymentMethodSelectProps) {
  return (
    <Select
      value={value}
      onValueChange={(next) => {
        const method = PAYMENT_METHODS.find((m) => m === next);
        if (method !== undefined) onChange(method);
      }}
    >
      <SelectTrigger {...field}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {PAYMENT_METHODS.map((method) => (
          <SelectItem key={method} value={method}>
            {t(`invoices.payment.${method}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
