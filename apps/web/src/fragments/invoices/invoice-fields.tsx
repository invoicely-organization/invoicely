import { useEffect, useId, useRef, type KeyboardEvent } from 'react';
import { Plus, TriangleAlertIcon } from 'lucide-react';
import { INVOICE_CURRENCY, INVOICE_NOTE_MAX_LENGTH, invoiceAddressOf } from '@invoicely/shared';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { CurrencySelect } from '../../components/currency-select';
import { DateInput } from '../../components/date-input';
import { DecimalInput } from '../../components/decimal-input';
import { DetailsSummary, SummaryValue } from '../../components/details-summary';
import { FieldMessage } from '../../components/field-message';
import { FormField, fieldId } from '../../components/form-field';
import { Input } from '../../components/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { Textarea } from '../../components/textarea';
import { cn } from '../../components/utils';
import { formatDate } from '../../helpers/date';
import { groupedIban } from '../../helpers/iban';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import type { BankAccount } from '../../services/bank-accounts';
import { useCounterparty } from '../../services/counterparties';
import type { InvoiceSums } from '../../services/issued-invoices';
import type { VatTreatment } from '../../services/vat-treatments';
import { ProductPicker } from '../products/product-picker';
import { UnitSelect } from '../products/unit-select';
import {
  emptyLine,
  lineWithProduct,
  lineWithText,
  numberStateOf,
  groundsOf,
  totalsRowsOf,
  type InvoiceLineValues,
  type InvoiceNumbering,
  type NumberState,
} from './invoice-values';
import { LINES_PATH, headPath, linePath, type InvoiceForm } from './use-invoice-form';

// The parts of the form „Нова фактура“ (invoice-form.tsx), in the order of the page: who the invoice is for,
// „Фактура №“, „Дати, валута, сметка“, the lines, „Общо“, and the question of „Издай“.

interface InvoiceCounterpartyBoxProps {
  readonly companyId: string;
  readonly counterpartyId: string;
}

// Under the chosen counterparty (the sketch of „Нова фактура“): who the invoice is for, as it will be printed: the
// name, then „ЕИК … · ДДС … · адрес“. While the counterparty loads, or when the read fails, the box is not drawn: the
// field above already names the choice.
export function InvoiceCounterpartyBox({ companyId, counterpartyId }: InvoiceCounterpartyBoxProps) {
  const { data } = useCounterparty(companyId, counterpartyId);
  if (data === undefined) return null;
  const parts = [
    data.eik === null ? null : t('invoices.party.eik', { eik: data.eik }),
    data.vatNumber === null ? null : t('invoices.party.vat', { vatNumber: data.vatNumber }),
    invoiceAddressOf(data),
  ].filter((part) => part !== null);
  return (
    <div className="flex flex-col gap-1 rounded-xl bg-muted px-4.5 py-3.5">
      <p className="font-semibold">{data.name}</p>
      {parts.length > 0 && <p className="text-sm text-muted-foreground">{parts.join(t('invoices.partSeparator'))}</p>}
    </div>
  );
}

interface InvoiceNumberFieldProps {
  readonly form: InvoiceForm;
  readonly numbering: InvoiceNumbering;
}

/** „Липсват номера 0000000033 до 0000000039.“, or „Липсва номер 0000000033.“ for one. */
function skippedText(from: string, to: string): string {
  return from === to ? t('invoices.number.skippedOne', { n: from }) : t('invoices.number.skipped', { from, to });
}

// Only the first invoice has a line under the field; the next number needs none.
function hintOf(state: NumberState): string | undefined {
  return state.kind === 'first' ? t('invoices.number.first') : undefined;
}

// „Фактура №“ of „Нова фактура“ (the approved sketches 1, 3б, 3д): the number is written in the invoice
// itself. Before the first invoice it is empty with the suggestion of the server; after it, the next number, with no
// text under it; a jump forward is allowed with a yellow warning and „Върни …“. A number that is issued or
// before the last one is said under it at „Издай“ (the rule of the contract, the same the api refuses with).
export function InvoiceNumberField({ form, numbering }: InvoiceNumberFieldProps) {
  const warningId = useId();
  const path = headPath('requestedNumber');
  const typed = form.values.requestedNumber;
  const error = form.errors[path];
  const state = numberStateOf(numbering, typed);
  const skip = state.kind === 'skip' && error === undefined ? state : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="md:max-w-xs">
        <FormField name={path} label={t('invoices.field.number')} hint={error === undefined ? hintOf(state) : undefined} error={error}>
          <Input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={typed}
            placeholder={state.kind === 'first' ? t('invoices.number.placeholder', { n: state.suggested }) : undefined}
            aria-describedby={skip === null ? undefined : warningId}
            className={cn('font-mono tabular-nums', skip !== null && 'border-warning focus-visible:border-warning')}
            onChange={(event) => form.set('requestedNumber', event.target.value)}
          />
        </FormField>
      </div>
      {skip !== null && (
        <Alert id={warningId} variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription className="flex flex-col items-start gap-1">
            <p className="font-semibold">{skippedText(skip.from, skip.to)}</p>
            <p>{t('invoices.number.inOrder')}</p>
            <Button type="button" variant="link" size="inline" onClick={() => form.set('requestedNumber', skip.next)}>
              {t('invoices.number.back', { n: skip.next })}
            </Button>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}

// The value of „без сметка“ of the select of a bank account, because a list of Radix has no empty value.
const NO_ACCOUNT = 'none';

interface InvoiceDetailsProps {
  readonly form: InvoiceForm;
  /** The bank accounts of the company in the currency of the invoice. */
  readonly bankAccounts: readonly BankAccount[];
}

function accountText(account: BankAccount): string {
  return t('invoices.accountLine', { iban: groupedIban(account.iban), bank: account.bankName });
}

// „Дати, валута, сметка“ of „Нова фактура“ (the approved sketches): collapsed, one line says what the invoice will
// carry (the rule "детайлите са скрити"); open, the bank account, the three dates, the currency (the euro)
// and the note.
export function InvoiceDetails({ form, bankAccounts }: InvoiceDetailsProps) {
  const { values, errors } = form;
  const account = bankAccounts.find((a) => a.id === values.bankAccountId);

  if (!form.detailsOpen) {
    const hasNote = values.note.trim() !== '';
    return (
      <DetailsSummary
        label={t('invoices.details.label')}
        changeLabel={t('invoices.details.change')}
        onChange={() => form.setDetailsOpen(true)}
        parts={[
          <SummaryValue key="issue" label={t('invoices.details.issuedOn')} value={values.issueDate === null ? t('invoices.details.noDate') : formatDate(values.issueDate)} />,
          <SummaryValue
            key="event"
            label={t('invoices.details.taxEvent')}
            value={values.taxEventDate === null ? t('invoices.details.noDate') : formatDate(values.taxEventDate)}
          />,
          <SummaryValue key="currency" label={t('invoices.details.currency')} value={INVOICE_CURRENCY} />,
          account === undefined ? t('invoices.details.noAccount') : <SummaryValue key="account" label={t('invoices.details.account')} value={accountText(account)} />,
          ...(values.dueDate === null && !hasNote
            ? [t('invoices.details.noDueNoNote')]
            : [
                values.dueDate === null ? (
                  t('invoices.details.noDue')
                ) : (
                  <SummaryValue key="due" label={t('invoices.details.due')} value={formatDate(values.dueDate)} />
                ),
                hasNote ? t('invoices.details.withNote') : t('invoices.details.noNote'),
              ]),
        ]}
      />
    );
  }

  return (
    <div role="group" aria-label={t('invoices.details.label')} className="flex flex-col gap-5 rounded-xl bg-muted px-4.5 py-3.5">
      <div className="grid gap-5 md:grid-cols-2">
        <FormField name={headPath('bankAccountId')} label={t('invoices.field.bankAccount')} error={errors[headPath('bankAccountId')]}>
          <BankAccountSelect bankAccounts={bankAccounts} value={values.bankAccountId} onChange={(id) => form.set('bankAccountId', id)} />
        </FormField>
        <FormField name={headPath('issueDate')} label={t('invoices.field.issueDate')} error={errors[headPath('issueDate')]}>
          <DateInput value={values.issueDate} onChange={(date) => form.set('issueDate', date)} />
        </FormField>
        <FormField name={headPath('taxEventDate')} label={t('invoices.field.taxEventDate')} error={errors[headPath('taxEventDate')]}>
          <DateInput value={values.taxEventDate} onChange={(date) => form.set('taxEventDate', date)} />
        </FormField>
        <FormField name={headPath('dueDate')} label={t('invoices.field.dueDate')} error={errors[headPath('dueDate')]}>
          <DateInput value={values.dueDate} onChange={(date) => form.set('dueDate', date)} />
        </FormField>
        <FormField name="currency" label={t('invoices.field.currency')}>
          <CurrencySelect value={INVOICE_CURRENCY} onChange={() => undefined} disabled />
        </FormField>
      </div>
      <FormField
        name={headPath('note')}
        label={t('invoices.field.note')}
        hint={t('invoices.field.noteHint', { max: INVOICE_NOTE_MAX_LENGTH })}
        error={errors[headPath('note')]}
      >
        <Textarea value={values.note} placeholder={t('invoices.field.notePlaceholder')} onChange={(event) => form.set('note', event.target.value)} />
      </FormField>
      <Button type="button" variant="link" size="inline" className="self-start" onClick={() => form.setDetailsOpen(false)}>
        {t('invoices.details.hide')}
      </Button>
    </div>
  );
}

interface BankAccountSelectProps {
  readonly bankAccounts: readonly BankAccount[];
  readonly value: string | null;
  readonly onChange: (id: string | null) => void;
  /** Given by FormField: the label points to the trigger, the error is tied to it. */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

function BankAccountSelect({ bankAccounts, value, onChange, ...field }: BankAccountSelectProps) {
  return (
    <Select value={value ?? NO_ACCOUNT} onValueChange={(next) => onChange(next === NO_ACCOUNT ? null : next)}>
      <SelectTrigger {...field}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_ACCOUNT}>{t('invoices.details.noAccount')}</SelectItem>
        {bankAccounts.map((account) => (
          <SelectItem key={account.id} value={account.id}>
            {accountText(account)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface InvoiceLinesProps {
  readonly companyId: string;
  readonly form: InvoiceForm;
  /** What the VAT of a line offers: the treatments of the date for the kind of the client. */
  readonly treatments: readonly VatTreatment[];
  /** Every treatment of the date: a line that carries one not for the client still shows it by its name. */
  readonly allTreatments: readonly VatTreatment[];
  /** The treatment a new line starts with: the one of the client. */
  readonly lineTreatment: string;
  /** Said under the lines, e.g. what the VAT of a client outside the EU is. */
  readonly note?: string | undefined;
  /** The sums of the lines as the server worked them out, in the order of the lines; undefined before the first answer. */
  readonly sums: InvoiceSums | undefined;
}

// The columns of a line from 768 px (md) up, of 12, as the sketches draw them: the product or service 4, the quantity
// and the unit 1 each, the price and the VAT 2 each, the value and „Махни“ 1 each. Below it one column of the width of
// the screen; no field may widen it (min-w-0), so a long VAT choice is cut, not scrolled sideways.
const ROW = 'grid grid-cols-1 gap-3 md:grid-cols-12 md:items-start *:min-w-0';
const LINES_ERROR_ID = `${fieldId(LINES_PATH)}-error`;

// The lines of „Нова фактура“ (the approved sketches 3, 3а): on each row what is sold,
// typed or taken from „Продукти и услуги“, the quantity, the unit, the price of a unit, the VAT and the value. No code
// of a product; a new line is 1 „бр.“. The value of a line comes from the server.
export function InvoiceLines({ companyId, form, treatments, allTreatments, lineTreatment, note, sums }: InvoiceLinesProps) {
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
          treatments={withCarried(treatments, allTreatments, line.vatTreatmentId)}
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

// The choice of the VAT of a line: what is offered, and after it the treatment the line carries when it is not offered.
function withCarried(offered: readonly VatTreatment[], all: readonly VatTreatment[], carriedId: string): readonly VatTreatment[] {
  if (offered.some((treatment) => treatment.id === carriedId)) return offered;
  const carried = all.find((treatment) => treatment.id === carriedId);
  return carried === undefined ? offered : [...offered, carried];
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
        {/* The unit column is 1 of 12 (about 60 px at 1280): without the arrow and with less padding „кВтч“ fits. */}
        <UnitSelect
          value={line.unitCode}
          onChange={(unitCode) => onChange({ unitCode })}
          compact
        />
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
  /** Given by FormField: the label points to the trigger, the error is tied to it. */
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

interface InvoiceTotalsProps {
  /** The sums as the server worked them out; undefined before its first answer. */
  readonly sums: Pick<InvoiceSums, 'netCents' | 'vatCents' | 'grossCents' | 'vatBreakdown'> | undefined;
}

// The sums of „Нова фактура“: „За плащане“ in large type; under it the base of each VAT treatment, the VAT of each
// rate and the whole VAT (the VAT is worked out once for a treatment, ADR-0006), then the ground of each supply without
// VAT. Every sum is the server's. The number is in „Фактура №“, not here.
export function InvoiceTotals({ sums }: InvoiceTotalsProps) {
  const money = (cents: number | undefined): string => (cents === undefined ? t('invoices.noValue') : formatMoney(cents, INVOICE_CURRENCY));
  return (
    <section aria-label={t('invoices.totals.label')} className="flex flex-col gap-2 rounded-xl bg-muted p-card md:ml-auto md:w-80">
      <p className="text-sm text-muted-foreground">{t('invoices.totals.label')}</p>
      <p className="text-display font-bold tracking-tight tabular-nums">{money(sums?.grossCents)}</p>
      <dl className="flex flex-col gap-1 border-t pt-2 text-sm">
        {sums !== undefined && <TotalsRows sums={sums} currency={INVOICE_CURRENCY} />}
      </dl>
      {sums !== undefined && <Grounds vatBreakdown={sums.vatBreakdown} />}
    </section>
  );
}

/** The rows of the sums under „За плащане“, inside a `dl`: a long name wraps, the sum stays on one line. */
export function TotalsRows({ sums, currency }: { readonly sums: Pick<InvoiceSums, 'vatCents' | 'vatBreakdown'>; readonly currency: string }) {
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
export function Grounds({ vatBreakdown }: { readonly vatBreakdown: InvoiceSums['vatBreakdown'] }) {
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

/** The question of „Издай“: the number, the counterparty, the sum and the numbers a jump leaves out. */
export interface IssueQuestion {
  readonly number: string;
  readonly name: string;
  readonly grossCents: number;
  readonly skipped: { readonly from: string; readonly to: string } | null;
}

interface InvoiceQuestionProps {
  readonly question: IssueQuestion;
  readonly pending: boolean;
  /** „Откажи“ or Esc: the buttons come back. */
  readonly onCancel: () => void;
  readonly onIssue: () => void;
}

// The question before an invoice is issued (the approved sketches 3в, 3д): it takes the place of the
// buttons at the end of the form, which stays in view; no window. „Издай“ takes the focus and is described by the
// question, so a screen reader says it and Enter answers it.
export function InvoiceQuestion({ question, pending, onCancel, onIssue }: InvoiceQuestionProps) {
  const questionId = useId();
  const noteId = useId();
  const issueButton = useRef<HTMLButtonElement>(null);
  const { skipped } = question;

  useEffect(() => {
    issueButton.current?.focus();
  }, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    onCancel();
  }

  return (
    <div
      role="group"
      aria-labelledby={questionId}
      onKeyDown={onKeyDown}
      className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-muted p-card"
    >
      <div className="flex flex-col gap-1">
        <p id={questionId} className="font-semibold">
          {t('invoices.question', { number: question.number, name: question.name, sum: formatMoney(question.grossCents, INVOICE_CURRENCY) })}
        </p>
        <p id={noteId} className="text-sm text-muted-foreground">
          {skipped !== null && (
            <span className="font-medium text-warning">
              {skipped.from === skipped.to
                ? t('invoices.questionSkippedOne', { n: skipped.from })
                : t('invoices.questionSkipped', { from: skipped.from, to: skipped.to })}{' '}
            </span>
          )}
          {t('invoices.questionNote')}
        </p>
      </div>
      <div className="flex gap-3">
        <Button type="button" variant="outline" disabled={pending} onClick={onCancel}>
          {t('form.confirmCancel')}
        </Button>
        <Button ref={issueButton} type="button" disabled={pending} aria-busy={pending} aria-describedby={`${questionId} ${noteId}`} onClick={onIssue}>
          {t('invoices.issue')}
        </Button>
      </div>
    </div>
  );
}
