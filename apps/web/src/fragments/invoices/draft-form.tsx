import { useRef, useState } from 'react';
import { CheckIcon, InfoIcon, PencilLine, Plus, SearchIcon, Trash2, TriangleAlertIcon, XIcon } from 'lucide-react';
import { DOCUMENT_REASON_MAX_LENGTH, FREE_LEGAL_BASIS_MAX_LENGTH, ORDER_REFERENCE_MAX_LENGTH } from '@invoicely/shared';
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
import { Segmented } from '../../components/segmented';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { Textarea } from '../../components/textarea';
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
import { useVatTreatments, type VatTreatment } from '../../services/vat-treatments';
import { ProductPicker } from '../products/product-picker';
import { UnitSelect } from '../products/unit-select';
import { DraftCounterparty } from './draft-counterparty';
import { Totals } from './invoice-fields';
import {
  BASIS_KINDS,
  casesMatching,
  issuedToast,
  lineVatOf,
  linesVatOf,
  linesWithBasis,
  linesWithVat,
  lineWithPrice,
  lineWithProduct,
  lineWithProductPrice,
  lineWithText,
  needsConvertedPrice,
  productPriceNoteText,
  rateChoicesOf,
  treatmentsFor,
  vatChoicesOf,
  type BasisKind,
  type DraftLineValues,
  type RateChoice,
  type VatChoices,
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
  const [busy, setBusy] = useState<'issue' | 'delete' | null>(null);
  // One Idempotency-Key for „Издай“ of one version of the draft: a second click issues nothing twice.
  const issueKeys = useRef(new Map<number, string>());
  // The VAT of a line is chosen among the treatments of the day of the tax event, for the kind of the counterparty.
  const treatments = useVatTreatments(companyId, saved.kind, saved.treatmentDate);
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
      <NumberBlock draft={draft} />
      <Dates draft={draft} />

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
      {/* The number of the order of the client, under „От“ and „До“ (Yoan, 18.12.2026). */}
      <div className="@container">
        <div className="grid grid-cols-1 gap-3 *:min-w-0 @sm:grid-cols-2">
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

// The number, under the kind and „Чернова“ of the head of the panel (spec „Черновата с „От / До“…“: the number first,
// then the dates).
function NumberBlock({ draft }: { readonly draft: Draft }) {
  const { saved } = draft;
  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-3 *:min-w-0 @sm:grid-cols-2">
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
      </div>
    </div>
  );
}

// The dates and the currency, under the number: one folded row „Дата … · данъчно събитие … · падеж … · EUR“ that opens
// to the fields (Yoan, 18.12.2026: not always open). It opens by itself while one of them has a problem, so the
// reason in „Остава“ is next to its field. How it is paid is the last block of the form.
function Dates({ draft }: { readonly draft: Draft }) {
  const { values, saved } = draft;
  const [open, setOpen] = useState(false);
  const problem = (field: string): string | undefined => saved.problems.find((p) => p.field === field)?.text;
  // A note is in the currency of its invoice: the api refuses another one.
  const isNote = saved.kind === 'credit_note' || saved.kind === 'debit_note';
  const hasProblem = ['issueDate', 'taxEventDate', 'dueDate', 'currency'].some((field) => problem(field) !== undefined);
  const shown = open || hasProblem;
  const summary = [
    t('invoices.summary.date', { date: values.issueDate === null ? t('invoices.details.noDate') : formatDate(values.issueDate) }),
    t('invoices.summary.taxEvent', { date: values.taxEventDate === null ? t('invoices.details.noDate') : formatDate(values.taxEventDate) }),
    values.dueDate === null ? t('invoices.details.noDue') : t('invoices.summary.due', { date: formatDate(values.dueDate) }),
    values.currency,
  ].join(t('sales.panel.separator'));
  return (
    <section aria-label={t('invoices.dates.heading')} className="@container flex flex-col gap-3 rounded-xl bg-secondary p-3">
      <button
        type="button"
        aria-expanded={shown}
        disabled={hasProblem}
        className="flex w-full items-baseline justify-between gap-3 rounded-xs text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
        onClick={() => setOpen(!open)}
      >
        <span className="min-w-0 text-muted-foreground wrap-break-word">{summary}</span>
        {!hasProblem && (
          <span className="shrink-0 font-medium underline decoration-border decoration-2 underline-offset-4">{t(open ? 'invoices.hide' : 'invoices.change')}</span>
        )}
      </button>
      {shown && (
        // Four columns where the panel is wide, two where two dates fit side by side, one on a phone.
        <div className="grid grid-cols-1 gap-3 *:min-w-0 @sm:grid-cols-2 @xl:grid-cols-4">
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
        </div>
      )}
    </section>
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

// The VAT of a draft, under „Данъчна основа“ (spec „Черновата с „От / До“…“, INV-297, by the approved prototype
// prototype/chernova-dds): „Начислява се ДДС“ with 20 % or 9 % for all the lines; „ДДС на всеки ред“ with 20 %, 9 % or
// 0 % on each line; and „Основание за неначисляване на ДДС“, one for every line without VAT, chosen from the list of
// the law grouped by kind, with a search, or written freely after its kind is chosen. The lines carry the treatments;
// the api says what remains.

/** What the line shows in „ДДС на всеки ред“: the id of its rate, „0“ for a line without VAT, empty for neither. */
const ZERO = '0';

interface DraftVat {
  readonly choices: VatChoices;
  /** „Начислява се ДДС“. */
  readonly charge: boolean;
  /** „ДДС на всеки ред“. */
  readonly perLine: boolean;
  /** The rate of every line, when one rate is for all of them. */
  readonly rateId: string | null;
  /** The basis of the lines without VAT: the one they carry, or the one chosen last. */
  readonly basis: VatTreatment | null;
  /** The list of the bases is open. */
  readonly picking: boolean;
  /** The basis is shown: a line is without VAT, or is about to be. */
  readonly needsBasis: boolean;
  /** No VAT is wanted for the document or a line, and no basis is chosen yet: „Остава“ says so. */
  readonly pending: boolean;
  readonly lineChoice: (line: DraftLineValues) => string;
  readonly setCharge: (on: boolean) => void;
  readonly setRate: (id: string) => void;
  readonly setPerLine: (on: boolean) => void;
  readonly setLineVat: (key: string, value: string) => void;
  readonly pickBasis: (id: string) => void;
  readonly setPicking: (open: boolean) => void;
  /** A new counterparty: the api moves the lines, what waited for a basis is over. */
  readonly reset: () => void;
}

/** The VAT of the draft: read from its lines, and what the person has chosen that the lines cannot say yet. */
function useDraftVat(draft: Draft, all: readonly VatTreatment[], offered: readonly VatTreatment[], startsWith: VatTreatment | undefined): DraftVat {
  const { lines } = draft.values;
  const choices = vatChoicesOf(offered);
  const now = linesVatOf(lines, all);
  // „Начислява се ДДС“ cleared before a basis is chosen; the lines marked 0 % before it.
  const [noVat, setNoVat] = useState(false);
  const [pendingZero, setPendingZero] = useState<ReadonlySet<string>>(new Set());
  // „ДДС на всеки ред“ as ticked; null: as the lines are.
  const [perLineWanted, setPerLineWanted] = useState<boolean | null>(null);
  const [lastBasisId, setLastBasisId] = useState<string | null>(null);
  const [lastRateId, setLastRateId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);

  const charge = !noVat && (lines.length === 0 ? lineVatOf(startsWith) === 'rate' : now.charge);
  const perLine = charge && (perLineWanted ?? now.perLine);
  const offeredBasis = (id: string | null): VatTreatment | undefined => (id === null ? undefined : offered.find((one) => one.id === id && one.basisKind !== null));
  const basis = all.find((one) => one.id === now.basisId) ?? offeredBasis(lastBasisId) ?? null;
  const zeroLines = lines.filter((line) => pendingZero.has(line.key) || lineVatOf(all.find((one) => one.id === line.vatTreatmentId)) === 'basis');
  const pending = noVat || lines.some((line) => pendingZero.has(line.key));
  const rateOf = (): string | undefined => now.rateId ?? offered.find((one) => one.id === lastRateId)?.id ?? choices.rates[0]?.id;

  return {
    choices,
    charge,
    perLine,
    rateId: perLine ? null : now.rateId,
    basis,
    picking: picking || (pending && basis === null),
    needsBasis: choices.registered && (!charge || zeroLines.length > 0),
    pending,
    lineChoice: (line) => {
      if (pendingZero.has(line.key)) return ZERO;
      const kind = lineVatOf(all.find((one) => one.id === line.vatTreatmentId));
      return kind === 'rate' ? line.vatTreatmentId : kind === 'basis' ? ZERO : '';
    },
    setCharge: (on) => {
      setPendingZero(new Set());
      if (on) {
        setNoVat(false);
        setPerLineWanted(false);
        const rate = rateOf();
        if (rate !== undefined) draft.setLines(linesWithVat(lines, rate));
        return;
      }
      setPerLineWanted(false);
      const known = basis === null ? undefined : offeredBasis(basis.id);
      if (known === undefined) {
        setNoVat(true);
        setPicking(true);
      } else draft.setLines(linesWithVat(lines, known.id));
    },
    setRate: (id) => {
      setLastRateId(id);
      draft.setLines(linesWithVat(lines, id));
    },
    setPerLine: (on) => {
      setPerLineWanted(on);
      if (on) return;
      setPendingZero(new Set());
      const rate = rateOf();
      if (rate !== undefined) draft.setLines(linesWithVat(lines, rate));
    },
    setLineVat: (key, value) => {
      const others = new Set([...pendingZero].filter((one) => one !== key));
      if (value !== ZERO) {
        setLastRateId(value);
        setPendingZero(others);
        draft.setLines(lines.map((line) => (line.key === key ? { ...line, vatTreatmentId: value } : line)));
        return;
      }
      const known = basis === null ? undefined : offeredBasis(basis.id);
      if (known !== undefined) {
        setPendingZero(others);
        draft.setLines(lines.map((line) => (line.key === key ? { ...line, vatTreatmentId: known.id } : line)));
      } else {
        setPendingZero(new Set([...others, key]));
        setPicking(true);
      }
    },
    pickBasis: (id) => {
      const also = noVat ? new Set(lines.map((line) => line.key)) : pendingZero;
      setLastBasisId(id);
      setNoVat(false);
      setPendingZero(new Set());
      setPicking(false);
      draft.setLines(linesWithBasis(lines, all, id, also));
    },
    setPicking,
    reset: () => {
      setNoVat(false);
      setPendingZero(new Set());
      setPerLineWanted(null);
      setPicking(false);
    },
  };
}

/** „20 %“ of a rate of 2000 basis points. */
function rateLabel(rateBp: number | null): string {
  return `${String((rateBp ?? 0) / 100)} %`;
}

/** „ДДС на всеки ред“ beside the value of a line: its 20 %, 9 % or 0 %. */
function LineVatChoice({ vat, line, n }: { readonly vat: DraftVat; readonly line: DraftLineValues; readonly n: number }) {
  const options = [...vat.choices.rates.map((rate) => ({ value: rate.id, label: rateLabel(rate.vatRateBp) })), { value: ZERO, label: t('invoices.line.zero') }];
  return <Segmented label={t('invoices.line.vatOf', { n })} options={options} value={vat.lineChoice(line)} onValueChange={(value) => vat.setLineVat(line.key, value)} />;
}

interface VatBlockProps {
  readonly vat: DraftVat;
  readonly freeLegalBasis: string;
  readonly onFreeLegalBasis: (text: string) => void;
  /** What the api says of the basis: two bases on one document, a free basis without its text. */
  readonly problem: string | undefined;
}

/** The ticks, the rate of all the lines and the basis, between „Данъчна основа“ and the rows of the sums. */
function VatBlock({ vat, freeLegalBasis, onFreeLegalBasis, problem }: VatBlockProps) {
  const { choices } = vat;
  let hint: string;
  if (!vat.charge) hint = t('invoices.vat.hintNone');
  else if (vat.perLine) hint = t('invoices.vat.hintPerLine');
  else hint = t('invoices.vat.hintAll', { rate: rateLabel(choices.rates.find((rate) => rate.id === vat.rateId)?.vatRateBp ?? choices.rates[0]?.vatRateBp ?? null) });
  return (
    <div className="flex flex-col gap-2 border-y py-3 text-sm">
      <SectionLabel>{t('invoices.vat.heading')}</SectionLabel>
      {choices.registered ? (
        <>
          <Checkbox className="text-sm" label={t('invoices.vat.charge')} checked={vat.charge} onChange={(event) => vat.setCharge(event.target.checked)} />
          {vat.charge && !vat.perLine && choices.rates.length > 1 && (
            <Segmented
              label={t('invoices.vat.rate')}
              options={choices.rates.map((rate) => ({ value: rate.id, label: rateLabel(rate.vatRateBp) }))}
              value={vat.rateId ?? ''}
              onValueChange={vat.setRate}
            />
          )}
          <Checkbox className="text-sm" label={t('invoices.vat.perLine')} checked={vat.perLine} disabled={!vat.charge} onChange={(event) => vat.setPerLine(event.target.checked)} />
          <p className="text-xs text-muted-foreground wrap-break-word">{hint}</p>
          {vat.needsBasis && <BasisPicker vat={vat} freeLegalBasis={freeLegalBasis} onFreeLegalBasis={onFreeLegalBasis} />}
          {problem !== undefined && <p className="text-xs text-warning wrap-break-word">{problem}</p>}
        </>
      ) : (
        <p className="text-xs text-muted-foreground wrap-break-word">{t('invoices.vat.notRegistered')}</p>
      )}
    </div>
  );
}

function CaseRow({ treatment, chosen, onPick }: { readonly treatment: VatTreatment; readonly chosen: boolean; readonly onPick: () => void }) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onPick}
      className={cn('flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring', chosen && 'bg-secondary')}
    >
      <CheckIcon aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', !chosen && 'invisible')} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium wrap-break-word">{treatment.title}</span>
        <span className="block text-xs text-muted-foreground wrap-break-word">{treatment.legalBasis}</span>
      </span>
    </button>
  );
}

// „Основание за неначисляване на ДДС“: what is chosen, with „Смени“; it opens the list, grouped by kind, with a search,
// and „Друго основание…“ at its end. Only the cases this counterparty may carry: the api offers them.
function BasisPicker({ vat, freeLegalBasis, onFreeLegalBasis }: Omit<VatBlockProps, 'problem'>) {
  const [query, setQuery] = useState('');
  const { basis, choices } = vat;
  const found = casesMatching(choices.cases, query);
  const groups = BASIS_KINDS.map((kind) => ({ kind, items: found.filter((one) => one.basisKind === kind) })).filter((group) => group.items.length > 0);
  const typed = query.trim();
  const free = choices.free.find((one) => one.basisKind === 'exempt') ?? choices.free[0];
  function pick(id: string, text?: string): void {
    vat.pickBasis(id);
    if (text !== undefined && text !== '') onFreeLegalBasis(text);
    setQuery('');
  }
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">{t('invoices.basis.label')}</p>
      {basis !== null && !vat.picking && (
        <div className="flex items-start justify-between gap-2 rounded-xl border bg-card p-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium wrap-break-word">
              {basis.freeBasis && basis.basisKind !== null ? t('invoices.basis.free', { kind: t(`invoices.basis.kindShort.${basis.basisKind}`) }) : basis.title}
            </p>
            <p className="text-xs text-muted-foreground wrap-break-word">{basis.freeBasis ? freeLegalBasis.trim() || t('invoices.basis.write') : basis.legalBasis}</p>
          </div>
          <Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={() => vat.setPicking(true)}>
            {t('invoices.basis.change')}
          </Button>
        </div>
      )}
      {vat.picking && (
        <div className="flex flex-col gap-1 rounded-2xl border bg-popover p-2 shadow-sm">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <SearchIcon aria-hidden="true" className="absolute top-3 left-3 size-4 text-muted-foreground" />
              <Input type="search" aria-label={t('invoices.basis.search')} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('invoices.basis.search')} className="pl-9" />
            </div>
            {basis !== null && (
              <button type="button" aria-label={t('invoices.basis.close')} className="rounded-full p-2 outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring" onClick={() => vat.setPicking(false)}>
                <XIcon aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>
          <div className="max-h-96 min-h-0 overflow-y-auto">
            {groups.map((group) => (
              <div key={group.kind} className="pt-2">
                <SectionLabel className="px-2 pb-1">{t(`invoices.basis.kind.${group.kind}`)}</SectionLabel>
                {group.items.map((one) => (
                  <CaseRow key={one.id} treatment={one} chosen={basis?.id === one.id} onPick={() => pick(one.id)} />
                ))}
              </div>
            ))}
            {found.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground wrap-break-word">{t('invoices.basis.nothing', { query: typed })}</p>}
            {free !== undefined && (
              <button
                type="button"
                onClick={() => pick(basis?.freeBasis === true ? basis.id : free.id, typed)}
                className="mt-2 flex w-full items-center gap-2 rounded-xl border-t px-2 py-3 text-left text-sm font-medium outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
              >
                <PencilLine aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 wrap-break-word">{typed === '' ? t('invoices.basis.other') : t('invoices.basis.otherWith', { query: typed })}</span>
              </button>
            )}
          </div>
        </div>
      )}
      {basis?.freeBasis === true && !vat.picking && <FreeBasis vat={vat} kind={basis.basisKind} freeLegalBasis={freeLegalBasis} onFreeLegalBasis={onFreeLegalBasis} />}
    </div>
  );
}

// The free basis: first its kind (it decides the cell of the declaration), then the text that goes on the document.
function FreeBasis({ vat, kind, freeLegalBasis, onFreeLegalBasis }: Omit<VatBlockProps, 'problem'> & { readonly kind: BasisKind | null }) {
  const kinds = vat.choices.free.flatMap((one) => (one.basisKind === null ? [] : [{ value: one.id, kind: one.basisKind }]));
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-3">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">{t('invoices.basis.kindQuestion')}</p>
        <p className="text-xs text-muted-foreground">{t('invoices.basis.kindHint')}</p>
        <div role="group" aria-label={t('invoices.basis.kindQuestion')} className="flex flex-wrap gap-1.5">
          {kinds.map((one) => (
            <button
              key={one.value}
              type="button"
              aria-pressed={one.kind === kind}
              onClick={() => vat.pickBasis(one.value)}
              className={cn(
                'rounded-full border px-3 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring',
                one.kind === kind ? 'border-foreground bg-foreground text-background' : 'hover:bg-secondary',
              )}
            >
              {t(`invoices.basis.kindShort.${one.kind}`)}
            </button>
          ))}
        </div>
        {kind !== null && <p className="text-xs text-muted-foreground wrap-break-word">{t(`invoices.basis.kindNote.${kind}`)}</p>}
      </div>
      <FormField name="freeLegalBasis" label={t('invoices.basis.text')} hint={t('invoices.basis.textHint')}>
        <Textarea rows={2} maxLength={FREE_LEGAL_BASIS_MAX_LENGTH} value={freeLegalBasis} onChange={(event) => onFreeLegalBasis(event.target.value)} placeholder={t('invoices.basis.placeholder')} />
      </FormField>
    </div>
  );
}
