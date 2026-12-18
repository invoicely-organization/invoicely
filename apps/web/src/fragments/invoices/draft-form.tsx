import { useRef, useState } from 'react';
import { InfoIcon, Plus, Trash2, TriangleAlertIcon } from 'lucide-react';
import { DOCUMENT_REASON_MAX_LENGTH, ORDER_REFERENCE_MAX_LENGTH } from '@invoicely/shared';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { Checkbox } from '../../components/checkbox';
import { CurrencySelect } from '../../components/currency-select';
import { DateInput } from '../../components/date-input';
import { DecimalInput } from '../../components/decimal-input';
import { FormField } from '../../components/form-field';
import { IconButton } from '../../components/icon-button';
import { Input } from '../../components/input';
import { SectionLabel } from '../../components/section-label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { toast } from '../../components/toast';
import { cn } from '../../components/utils';
import { ApiError } from '../../helpers/api-error';
import { formatDate, todaySofia } from '../../helpers/date';
import { formatMoney } from '../../helpers/money';
import { t } from '../../i18n/t';
import { useBankAccounts, type BankAccount } from '../../services/bank-accounts';
import { productPriceIn, refreshProducts } from '../../services/products';
import { queryClient } from '../../services/query-client';
import { deleteDraft, issueDraft, salesDocumentKeys, type PaymentMethod, type SalesDocument } from '../../services/sales-documents';
import { useVatTreatments } from '../../services/vat-treatments';
import { ProductPicker } from '../products/product-picker';
import { UnitSelect } from '../products/unit-select';
import { DraftCounterparty } from './draft-counterparty';
import { LineVatChoice, VatBlock, useDraftVat, type DraftVat } from './draft-vat';
import { Totals } from './invoice-fields';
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

// The form of a draft, in the place of the register and the panel, top to bottom (spec „Черновата с „От / До“…“,
// INV-297): the dates and the currency in one row that opens, „От“ (the company) and „До“ (the counterparty), the
// lines, the sums with the VAT under „Данъчна основа“, the payment last, what remains before „Издай“, „Издай“ and
// „Изтрий“; the number and the kind are in the head of the panel above it. It keeps itself as it is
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
  const vat = useDraftVat(draft, all, offered, startsWith);
  const accounts = useBankAccounts(companyId);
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
    t('invoices.summary.taxEvent', { date: values.taxEventDate === null ? t('invoices.details.noDate') : formatDate(values.taxEventDate) }),
    values.dueDate === null ? t('invoices.details.noDue') : t('invoices.summary.due', { date: formatDate(values.dueDate) }),
    values.currency,
  ].join(t('sales.panel.separator'));
  // What remains: the api's, and a basis not chosen yet for a line or a document without VAT, which the lines cannot say.
  const remains = [...saved.problems.map((problem) => problem.text), ...(vat.pending ? [t('invoices.basis.pending')] : [])];

  return (
    <div className="flex flex-col gap-4">
      {draft.changedMeanwhile && (
        <Alert variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription>{t('invoices.changedMeanwhile')}</AlertDescription>
        </Alert>
      )}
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

      {/* „От“ and „До“ side by side where the panel is wide, one under the other on a phone. */}
      <div className="@container">
        <div className="grid grid-cols-1 items-start gap-2 *:min-w-0 @lg:grid-cols-2">
          <Issuer issuer={saved.issuer} />
          <DraftCounterparty
            companyId={companyId}
            counterpartyId={values.counterpartyId}
            party={saved.counterpartyId === values.counterpartyId ? saved.counterparty : null}
            onChoose={(id) => {
              vat.reset();
              draft.setCounterparty(id);
            }}
            fixed={isNote}
          />
        </div>
      </div>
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
            vat={vat}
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
      <Totals
        document={saved}
        vat={
          <VatBlock
            vat={vat}
            freeLegalBasis={values.freeLegalBasis}
            onFreeLegalBasis={(freeLegalBasis) => draft.change({ freeLegalBasis })}
            problem={saved.problems.find((problem) => problem.field === 'basis')?.text}
          />
        }
      />

      <PaymentBlock
        accounts={accounts.data?.items}
        failed={accounts.isError}
        method={values.paymentMethod}
        accountId={values.bankAccountId}
        currency={values.currency}
        onChange={(paymentMethod, bankAccountId) => draft.change({ paymentMethod, bankAccountId })}
      />

      {remains.length > 0 && (
        <div className="text-sm text-warning">
          <p className="font-semibold">{t('invoices.remains')}</p>
          <ul aria-label={t('invoices.remains')} className="list-disc pl-5">
            {remains.map((text, index) => (
              <li key={index} className="wrap-break-word">
                {text}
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
        <Button type="button" className="flex-1" disabled={remains.length > 0 || busy !== null} aria-busy={busy === 'issue'} onClick={() => void issue()}>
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
  /** The VAT of the document: with „ДДС на всеки ред“ the line shows its own. */
  readonly vat: DraftVat;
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
// price, the value, and with „ДДС на всеки ред“ its 20 %, 9 % or 0 %. On a wide panel all of it is one row; on a phone
// the VAT and the value go under the price.
function Line({ companyId, index, line, vat, netCents, vatMoved, currency, draftCurrency, rateDate, onChange, onUpdate, onRemove }: LineProps) {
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
    <div role="group" aria-label={t('invoices.line.label', { n })} className="@container flex flex-col gap-2 border-t pt-4 first:border-0 first:pt-0">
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
      <div className="grid grid-cols-12 items-end gap-2 *:min-w-0">
        <div className="col-span-3 @xl:col-span-2">
          <FormField name={path('quantity')} label={t('invoices.line.quantityShort')}>
            <DecimalInput value={line.quantity} onChange={(quantity) => onChange({ ...line, quantity })} />
          </FormField>
        </div>
        <div className="col-span-4 @xl:col-span-2">
          <FormField name={path('unitCode')} label={t('invoices.line.unit')}>
            <UnitSelect value={line.unitCode} onChange={(unitCode) => onChange({ ...line, unitCode })} />
          </FormField>
        </div>
        <div className="col-span-5 @xl:col-span-3">
          <FormField name={path('unitPrice')} label={t('invoices.line.unitPrice')}>
            <DecimalInput value={line.unitPrice} onChange={(unitPrice) => onChange(lineWithPrice(line, unitPrice))} placeholder={t('invoices.line.unitPricePlaceholder')} />
          </FormField>
        </div>
        <div className="col-span-12 flex items-end justify-between gap-3 @xl:col-span-5">
          {vat.perLine ? <LineVatChoice vat={vat} line={line} n={n} /> : <span />}
          <p className="flex h-10 shrink-0 items-center font-semibold whitespace-nowrap tabular-nums">
            <span className="sr-only">{t('invoices.line.value')} </span>
            {netCents === undefined ? t('invoices.noValue') : formatMoney(netCents, currency)}
          </p>
        </div>
      </div>
      {priceNote !== null && (
        <p className={`flex items-start gap-1.5 text-sm ${line.productPriceNote?.kind === 'converted' ? 'text-muted-foreground' : 'text-warning'}`}>
          {line.productPriceNote?.kind === 'converted' ? <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" /> : <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
          <span className="min-w-0 wrap-break-word">{priceNote}</span>
        </p>
      )}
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

// What the row „Дата … · данъчно събитие … · падеж … · EUR“ opens: the two dates, by when it is paid, the currency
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

// „От“: the company, in short, as the document will name it.
function Issuer({ issuer }: { readonly issuer: SalesDocument['issuer'] }) {
  const numbers = [issuer.eik === null ? null : t('invoices.party.eik', { eik: issuer.eik }), issuer.vatNumber === null ? t('invoices.party.notRegistered') : t('invoices.party.vat', { vatNumber: issuer.vatNumber })].filter(
    (part) => part !== null,
  );
  return (
    <div className="rounded-xl border p-3 text-sm">
      <SectionLabel>{t('invoices.party.from')}</SectionLabel>
      <p className="font-semibold wrap-break-word">{issuer.name}</p>
      {issuer.address !== null && <p className="text-muted-foreground wrap-break-word">{issuer.address}</p>}
      <p className="text-muted-foreground wrap-break-word">{numbers.join(t('sales.panel.separator'))}</p>
    </div>
  );
}

/** The account a document paid by bank starts with: the default one in its currency, else one in its currency, else the default. */
function accountFor(accounts: readonly BankAccount[], currency: string): BankAccount | undefined {
  const rank = (account: BankAccount): number => (account.currency === currency ? 2 : 0) + (account.isDefault ? 1 : 0);
  return [...accounts].sort((a, b) => rank(b) - rank(a))[0];
}

/** „00000000“ in groups of four, as a bank prints an IBAN. */
function groupedIban(iban: string): string {
  return iban.replace(/(.{4})/g, '$1 ').trim();
}

interface PaymentBlockProps {
  /** The accounts of the company; undefined while they load. */
  readonly accounts: readonly BankAccount[] | undefined;
  readonly failed: boolean;
  readonly method: PaymentMethod;
  readonly accountId: string | null;
  readonly currency: string;
  readonly onChange: (method: PaymentMethod, accountId: string | null) => void;
}

// The last block: „По банка“ or „В брой“, and by bank the account, chosen here among the accounts of the company. A
// draft starts by bank with the account when the company has one, in cash when it has none (packages/domain).
function PaymentBlock({ accounts, failed, method, accountId, currency, onChange }: PaymentBlockProps) {
  // „С карта“ only for a draft that has it already: it is not offered.
  const methods: readonly PaymentMethod[] = method === 'card' ? ['bank_transfer', 'cash', 'card'] : ['bank_transfer', 'cash'];
  const account = accounts?.find((one) => one.id === accountId);
  function choose(next: PaymentMethod): void {
    if (next === method) return;
    onChange(next, next === 'bank_transfer' ? (account ?? accountFor(accounts ?? [], currency))?.id ?? null : null);
  }
  return (
    <section aria-label={t('invoices.paymentBlock.heading')} className="flex flex-col gap-3 rounded-xl border p-3 text-sm">
      <SectionLabel>{t('invoices.paymentBlock.heading')}</SectionLabel>
      <div role="radiogroup" aria-label={t('invoices.field.paymentMethod')} className="flex flex-wrap gap-x-6 gap-y-2">
        {methods.map((one) => (
          <label key={one} className="flex cursor-pointer items-center gap-2.5 text-base">
            <input
              type="radio"
              name="paymentMethod"
              className="size-4 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              checked={method === one}
              onChange={() => choose(one)}
            />
            {t(`invoices.payment.${one}`)}
          </label>
        ))}
      </div>
      {method === 'bank_transfer' && failed && <p className="text-destructive">{t('invoices.paymentBlock.accountsFailed')}</p>}
      {method === 'bank_transfer' && accounts !== undefined && accounts.length === 0 && (
        <p className="flex items-start gap-1.5 text-warning">
          <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          <span className="min-w-0 wrap-break-word">{t('invoices.paymentBlock.noAccount')}</span>
        </p>
      )}
      {method === 'bank_transfer' && accounts !== undefined && accounts.length > 0 && (
        <div role="radiogroup" aria-label={t('invoices.paymentBlock.account')} className="flex flex-col gap-2">
          {accounts.map((one) => {
            const chosen = one.id === accountId;
            return (
              <button
                key={one.id}
                type="button"
                role="radio"
                aria-checked={chosen}
                onClick={() => onChange('bank_transfer', one.id)}
                className={cn(
                  'flex w-full items-start gap-3 rounded-xl border p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  chosen ? 'border-foreground bg-secondary' : 'hover:bg-secondary',
                )}
              >
                <span aria-hidden="true" className={cn('mt-1 size-3.5 shrink-0 rounded-full border-2', chosen ? 'border-foreground bg-foreground' : 'border-input')} />
                <span className="min-w-0">
                  <span className="block font-semibold wrap-break-word">{t('invoices.paymentBlock.accountName', { bank: one.bankName, currency: one.currency })}</span>
                  <span className="block text-muted-foreground wrap-break-word tabular-nums">{groupedIban(one.iban)}</span>
                </span>
              </button>
            );
          })}
          {account !== undefined && account.currency !== currency && (
            <p className="text-muted-foreground wrap-break-word">{t('invoices.paymentBlock.otherCurrency', { account: account.currency, document: currency })}</p>
          )}
        </div>
      )}
      {method === 'cash' && <p className="text-muted-foreground">{t('invoices.paymentBlock.cash')}</p>}
      {method === 'card' && <p className="text-muted-foreground">{t('invoices.paymentBlock.card')}</p>}
    </section>
  );
}
