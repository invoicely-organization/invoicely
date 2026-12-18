import type { Currency, RateBasis, UnitCode } from '@invoicely/shared';
import type { StatusTone } from '../../components/status-badge';
import { formatDate } from '../../helpers/date';
import { formatMoney, formatUnitPrice, unitPriceWithCents } from '../../helpers/money';
import { t, type TextKey } from '../../i18n/t';
import type { CounterpartyType } from '../../services/counterparties';
import type { PaymentMethod, SalesDocument, SalesDocumentChange, SalesDocumentState } from '../../services/sales-documents';
import type { VatTreatment } from '../../services/vat-treatments';

// What the panel and the form of a sales document make of a document, with no screen in it (the tests are in
// invoice-values.test.ts): a draft as its form holds it and as a change sends it, the VAT the choice of a line shows,
// the rows of the sums under the lines, the badge of a state and what „Редактирай“ does. Every rule is the api's (packages/domain): what
// remains before „Издай“, the VAT a line takes after a new counterparty, the sums, the products.

/** A line of the form of a draft. `key` names it on the screen; the server never sees it. */
export interface DraftLineValues {
  readonly key: string;
  readonly productId: string | null;
  readonly description: string;
  readonly unitCode: UnitCode;
  // Decimals as text with a point, as the api takes them; null while the field is empty.
  readonly quantity: string | null;
  readonly unitPrice: string | null;
  readonly vatTreatmentId: string;
  /** „Запази като продукт при издаване“. */
  readonly saveAsProduct: boolean;
  /**
   * What the form says under the price of the line about the price of its product in another currency: turned by the
   * rates of the ECB, or not taken because a rate is missing or could not be asked. Never sent; over when a price is
   * typed or another product or text is chosen.
   */
  readonly productPriceNote?: ProductPriceNote | undefined;
}

/** The price of a product in another currency than the document (`lineWithProductPrice`). */
export type ProductPriceNote =
  /** Turned: from the price of the product, by these rates (units of a currency for one euro). */
  | { readonly kind: 'converted'; readonly from: string; readonly fromCurrency: string; readonly currency: string; readonly rates: readonly { readonly currency: string; readonly rate: string; readonly rateDate: string }[] }
  /** Not taken: the ECB has not published a rate of `missing` for `date` yet. */
  | { readonly kind: 'noRate'; readonly from: string; readonly fromCurrency: string; readonly currency: string; readonly missing: string; readonly date: string }
  /** Not taken: the price could not be asked. */
  | { readonly kind: 'failed'; readonly from: string; readonly fromCurrency: string; readonly currency: string };

/** A draft as its form holds it. */
export interface DraftValues {
  readonly counterpartyId: string | null;
  /** The number as written: ten digits (ADR-0001). */
  readonly number: string;
  readonly issueDate: string | null;
  readonly taxEventDate: string | null;
  readonly dueDate: string | null;
  readonly currency: Currency;
  readonly paymentMethod: PaymentMethod;
  /** The account of the company the document is paid to; null for one paid in cash or a company without an account. */
  readonly bankAccountId: string | null;
  /** The basis for not charging VAT the person wrote („Друго основание…“); kept by the api only while a line needs it. */
  readonly freeLegalBasis: string;
  readonly orderReference: string;
  /** Of a note: why it is issued. */
  readonly reason: string;
  /** Of a note to an invoice in another currency: the rate of its invoice, or the one for the date of the note. */
  readonly rateBasis: RateBasis;
  readonly lines: readonly DraftLineValues[];
}

let lastKey = 0;
function nextKey(): string {
  lastKey += 1;
  return `line-${String(lastKey)}`;
}

/** A line as „Ред“ adds it: nothing written, one piece, with the VAT a line starts with. */
export function emptyLine(vatTreatmentId: string): DraftLineValues {
  return { key: nextKey(), productId: null, description: '', unitCode: 'H87', quantity: '1', unitPrice: null, vatTreatmentId, saveAsProduct: true };
}

/** A draft of the api as the values of its form. */
export function valuesOf(document: SalesDocument): DraftValues {
  return {
    counterpartyId: document.counterpartyId,
    number: document.number,
    issueDate: document.issueDate,
    taxEventDate: document.taxEventDate,
    dueDate: document.dueDate,
    currency: document.currency,
    paymentMethod: document.paymentMethod,
    bankAccountId: document.bankAccountId,
    freeLegalBasis: document.freeLegalBasis ?? '',
    orderReference: document.orderReference ?? '',
    reason: document.reason ?? '',
    rateBasis: document.rateBasis,
    lines: document.lines.map((line) => ({
      key: nextKey(),
      productId: line.productId,
      description: line.description,
      unitCode: line.unitCode,
      quantity: line.quantity,
      unitPrice: line.unitPrice === null ? null : unitPriceWithCents(line.unitPrice),
      vatTreatmentId: line.vatTreatmentId,
      saveAsProduct: line.saveAsProduct,
    })),
  };
}

/**
 * The values as a change of the draft `saved`, at its version. The number is sent only when another one is written,
 * and not the one the api has just refused (`refusedNumber`), so the rest of the draft is still saved; `gapNumber` is
 * the number the person has confirmed to take though it fills a gap of the sequence. An emptied date
 * of issue or of the tax event stays the saved one; an empty quantity goes as 0 and an empty price as none, and
 * „Остава“ names them. What the form does not show (the note) goes as it is saved.
 */
export function changeOf(values: DraftValues, saved: SalesDocument, refusedNumber: string | null, gapNumber: string | null = null): SalesDocumentChange {
  const number = values.number.trim();
  const order = values.orderReference.trim();
  const reason = values.reason.trim();
  const freeLegalBasis = values.freeLegalBasis.trim();
  return {
    counterpartyId: values.counterpartyId,
    number: number === saved.number || number === refusedNumber ? null : number,
    fillGap: number === gapNumber,
    issueDate: values.issueDate ?? saved.issueDate,
    taxEventDate: values.taxEventDate ?? saved.taxEventDate,
    dueDate: values.dueDate,
    currency: values.currency,
    paymentMethod: values.paymentMethod,
    orderReference: order === '' ? null : order,
    bankAccountId: values.bankAccountId,
    freeLegalBasis: freeLegalBasis === '' ? null : freeLegalBasis,
    note: saved.note,
    reason: reason === '' ? null : reason,
    rateBasis: values.rateBasis,
    lines: values.lines.map((line) => ({
      productId: line.productId,
      description: line.description,
      unitCode: line.unitCode,
      quantity: line.quantity ?? '0',
      unitPrice: line.unitPrice,
      vatTreatmentId: line.vatTreatmentId,
      saveAsProduct: line.saveAsProduct,
    })),
    version: saved.version,
  };
}

type PickedProduct = { readonly id: string; readonly name: string; readonly unitCode: UnitCode; readonly defaultUnitPrice: string | null; readonly priceCurrency: string };

/**
 * A line takes the name, the unit and the price of the product chosen for it (GLOSSARY „Ред на фактурата“): the price
 * of the product replaces the one typed, a product without a price leaves it. A price in another currency than the
 * document is turned by the api (`needsConvertedPrice`, then `lineWithProductPrice`); until then the line keeps its
 * price.
 */
export function lineWithProduct(line: DraftLineValues, product: PickedProduct, documentCurrency: string): DraftLineValues {
  const chosen = { ...withoutPriceNote(line), productId: product.id, description: product.name, unitCode: product.unitCode };
  if (product.defaultUnitPrice === null || product.priceCurrency !== documentCurrency) return chosen;
  return { ...chosen, unitPrice: unitPriceWithCents(product.defaultUnitPrice) };
}

/** The product has a price in another currency than the document: its price in the line is asked of the api. */
export function needsConvertedPrice(product: PickedProduct, documentCurrency: string): boolean {
  return product.defaultUnitPrice !== null && product.priceCurrency !== documentCurrency;
}

/**
 * The line after the api turned the price of its product into the currency of the document by the rates of the ECB:
 * it takes the price and says how it was turned; without a rate it keeps its price and says why. Null (the ask failed)
 * keeps the price too. A line that has meanwhile another product, or no product, is left as it is.
 */
export function lineWithProductPrice(
  line: DraftLineValues,
  product: PickedProduct,
  answer: { readonly unitPrice: string | null; readonly currency: string; readonly rates: readonly { readonly currency: string; readonly rate: string; readonly rateDate: string }[]; readonly missingRate: string | null } | null,
  asked: { readonly currency: string; readonly date: string },
): DraftLineValues {
  if (line.productId !== product.id || product.defaultUnitPrice === null) return line;
  const from = { from: product.defaultUnitPrice, fromCurrency: product.priceCurrency, currency: asked.currency };
  if (answer === null) return { ...line, productPriceNote: { kind: 'failed', ...from } };
  if (answer.unitPrice === null) return { ...line, productPriceNote: { kind: 'noRate', ...from, missing: answer.missingRate ?? product.priceCurrency, date: asked.date } };
  return { ...line, unitPrice: unitPriceWithCents(answer.unitPrice), productPriceNote: { kind: 'converted', ...from, rates: answer.rates } };
}

/** The text of a line typed: it is no longer the product chosen before, and becomes a product at „Издай“ again. */
export function lineWithText(line: DraftLineValues, description: string): DraftLineValues {
  return { ...withoutPriceNote(line), description, productId: null, saveAsProduct: line.productId === null ? line.saveAsProduct : true };
}

/** A price typed in the line: what was said of the price of its product is over. */
export function lineWithPrice(line: DraftLineValues, unitPrice: string | null): DraftLineValues {
  return { ...withoutPriceNote(line), unitPrice };
}

function withoutPriceNote(line: DraftLineValues): DraftLineValues {
  return { ...line, productPriceNote: undefined };
}

/** What the form says of a note on the price of a product, in the currency the document has now: none when the person
 * changed the currency of the document since. */
export function productPriceNoteText(note: ProductPriceNote | undefined, documentCurrency: string): string | null {
  if (note === undefined || note.currency !== documentCurrency) return null;
  const price = formatUnitPrice(note.from, note.fromCurrency);
  if (note.kind === 'failed') return t('invoices.line.productPriceFailed', { price, currency: note.currency });
  if (note.kind === 'noRate') return t('invoices.line.productPriceNoRate', { price, currency: note.missing, date: formatDate(note.date) });
  const date = note.rates.map((r) => r.rateDate).sort().at(-1) ?? '';
  const rates = note.rates.map((r) => `${formatFxRate(r.rate)} ${r.currency}`).join(' = ');
  return t('invoices.line.productPriceConverted', { price, date: formatDate(date), rates });
}

// The VAT of the lines by the client. The rules are of the api (packages/domain): it says for which kinds of
// counterparty a treatment is (`counterpartyTypes`) and moves the lines after a new counterparty; here they are read.

// Before a counterparty is chosen the lines are those of a sale to a company of Bulgaria.
const NO_COUNTERPARTY: CounterpartyType = 'bg_company';

/** The treatments the choice of the VAT of a line shows for this kind of counterparty. */
export function treatmentsFor(treatments: readonly VatTreatment[], type: CounterpartyType | null): readonly VatTreatment[] {
  return treatments.filter((treatment) => treatment.counterpartyTypes.includes(type ?? NO_COUNTERPARTY));
}

// The VAT of the whole document, under „Данъчна основа“ (spec „Черновата с „От / До“…“, INV-297): „Начислява се ДДС“
// with 20 % or 9 % for every line, „ДДС на всеки ред“ with 20 %, 9 % or 0 % on each line, and one basis for not
// charging VAT for every line without VAT (ЗДДС чл. 114, ал. 1, т. 12). The lines still carry their treatment: these
// functions only read and set it.

/** The kind of a supply without VAT, in the order the list of the bases shows them. */
export type BasisKind = NonNullable<VatTreatment['basisKind']>;
export const BASIS_KINDS: readonly BasisKind[] = ['zero', 'abroad', 'exempt', 'reverse'];

/** What the VAT of the document is chosen among, of the treatments offered for its counterparty. */
export interface VatChoices {
  /** A company registered for VAT: it has a rate to charge. Else every line is without VAT by ЗДДС чл. 113, ал. 9. */
  readonly registered: boolean;
  /** The plain rates, 20 % before 9 %. */
  readonly rates: readonly VatTreatment[];
  /** The bases of the list: a case of the law with its own article. */
  readonly cases: readonly VatTreatment[];
  /** „Друго основание…“: one per kind, the text written by the person. */
  readonly free: readonly VatTreatment[];
}

export function vatChoicesOf(offered: readonly VatTreatment[]): VatChoices {
  const rates = offered.filter((one) => one.vatRateBp !== null && one.vatRateBp > 0 && one.legalBasis === null).sort((a, b) => (b.vatRateBp ?? 0) - (a.vatRateBp ?? 0));
  return {
    registered: rates.length > 0,
    rates,
    cases: offered.filter((one) => one.basisKind !== null && !one.freeBasis),
    free: offered.filter((one) => one.freeBasis),
  };
}

/** A line with a rate, with a basis for not charging VAT, or with a treatment that is neither (of a company not registered). */
export type LineVat = 'rate' | 'basis' | 'other';

export function lineVatOf(treatment: VatTreatment | undefined): LineVat {
  if (treatment === undefined) return 'other';
  if (treatment.basisKind !== null) return 'basis';
  return treatment.vatRateBp !== null && treatment.vatRateBp > 0 ? 'rate' : 'other';
}

/** How the VAT of the lines stands now. */
export interface LinesVat {
  /** A line has a rate: „Начислява се ДДС“ is ticked. */
  readonly charge: boolean;
  /** The lines do not all carry the same treatment: „ДДС на всеки ред“ is ticked. */
  readonly perLine: boolean;
  /** The treatment of the first line with a rate, of the first line with a basis. */
  readonly rateId: string | null;
  readonly basisId: string | null;
}

export function linesVatOf(lines: readonly Pick<DraftLineValues, 'vatTreatmentId'>[], all: readonly VatTreatment[]): LinesVat {
  const kindOf = (id: string): LineVat => lineVatOf(all.find((one) => one.id === id));
  return {
    charge: lines.some((line) => kindOf(line.vatTreatmentId) === 'rate'),
    perLine: new Set(lines.map((line) => line.vatTreatmentId)).size > 1,
    rateId: lines.find((line) => kindOf(line.vatTreatmentId) === 'rate')?.vatTreatmentId ?? null,
    basisId: lines.find((line) => kindOf(line.vatTreatmentId) === 'basis')?.vatTreatmentId ?? null,
  };
}

/** Every line with the treatment `id`. */
export function linesWithVat(lines: readonly DraftLineValues[], id: string): readonly DraftLineValues[] {
  return lines.map((line) => (line.vatTreatmentId === id ? line : { ...line, vatTreatmentId: id }));
}

/**
 * The basis chosen for the document: every line without VAT takes it, and the lines in `also` (those marked 0 % before
 * a basis was chosen) with them. One basis for all of them (Yoan, 18.12.2026).
 */
export function linesWithBasis(lines: readonly DraftLineValues[], all: readonly VatTreatment[], basisId: string, also: ReadonlySet<string>): readonly DraftLineValues[] {
  return lines.map((line) =>
    line.vatTreatmentId !== basisId && (also.has(line.key) || lineVatOf(all.find((one) => one.id === line.vatTreatmentId)) === 'basis') ? { ...line, vatTreatmentId: basisId } : line,
  );
}

/** The cases of the list a search finds, by their title, their article or the name of their kind. */
export function casesMatching(cases: readonly VatTreatment[], query: string): readonly VatTreatment[] {
  const words = query.trim().toLowerCase();
  if (words === '') return cases;
  return cases.filter((one) => `${one.title} ${one.legalBasis ?? ''} ${one.basisKind === null ? '' : t(`invoices.basis.kind.${one.basisKind}`)}`.toLowerCase().includes(words));
}

/**
 * A written line whose VAT the api moved after a new counterparty (`vatChanges` of its answer), as the form keeps it
 * until the person has seen it: the line by its key, the VAT the person typed and the one the line carries now.
 */
export interface VatNotice {
  readonly key: string;
  readonly from: string;
  readonly to: string;
  readonly toId: string;
}

/**
 * The notices after an answer to the values `sent`: the ones before it and the lines the answer names. A line moved
 * again before the person saw the first notice keeps the VAT the person typed as what it was moved from.
 */
export function vatNoticesAfter(notices: readonly VatNotice[], sent: DraftValues, answer: Pick<SalesDocument, 'vatChanges'>): readonly VatNotice[] {
  if (answer.vatChanges.length === 0) return notices;
  const next = new Map(notices.map((notice) => [notice.key, notice]));
  for (const change of answer.vatChanges) {
    const key = sent.lines[change.line]?.key;
    if (key !== undefined) next.set(key, { key, from: next.get(key)?.from ?? change.from.title, to: change.to.title, toId: change.to.vatTreatmentId });
  }
  return [...next.values()];
}

/** A notice as the form shows it: `text` in the one message of the form, `mark` beside the VAT of the line `key`. */
export interface ShownVatNotice {
  readonly key: string;
  readonly text: string;
  readonly mark: string;
}

/**
 * The notices the form shows, in the order of the lines, each with its text by the place the line has now. One is over
 * when its line is removed, and when the person chooses another VAT for the line.
 */
export function vatNoticesShown(notices: readonly VatNotice[], lines: readonly DraftLineValues[]): readonly ShownVatNotice[] {
  return lines.flatMap((line, index) => {
    const notice = notices.find((one) => one.key === line.key && one.toId === line.vatTreatmentId);
    if (notice === undefined) return [];
    return [{ key: line.key, text: t('invoices.vatMoved', { n: index + 1, from: notice.from, to: notice.to }), mark: t('invoices.vatMoved.mark', { from: notice.from }) }];
  });
}

/** The sums of a document the rows under its lines are made of. */
export interface SalesSums {
  readonly vatCents: number;
  readonly vatBreakdown: SalesDocument['vatBreakdown'];
}

/** A row of the sums under the lines: its name and its sum in cents. */
export interface TotalsRow {
  readonly key: string;
  readonly label: string;
  readonly cents: number;
}

/**
 * The rows of the sums under the lines (ADR-0006): the base of each VAT treatment, „Основа 20%“ for a plain rate and
 * the title of the treatment for a supply with a ground; under it the VAT of a rate above 0, „ДДС 20%“; and the whole
 * VAT last. The VAT is of the treatment, never of a line.
 */
export function totalsRowsOf(sums: SalesSums): readonly TotalsRow[] {
  const rows: TotalsRow[] = [];
  for (const row of sums.vatBreakdown) {
    const plainRate = row.vatRateBp !== null && row.legalBasis === null;
    rows.push({ key: `${row.vatTreatmentId}-base`, label: plainRate ? t('invoices.totals.base', { rate: row.title }) : row.title, cents: row.netCents });
    if (row.vatRateBp !== null && row.vatRateBp > 0) rows.push({ key: `${row.vatTreatmentId}-vat`, label: t('invoices.totals.vat', { rate: row.title }), cents: row.vatCents });
  }
  rows.push({ key: 'vat-total', label: t('invoices.totals.vatTotal'), cents: sums.vatCents });
  return rows;
}

/** A rate of exchange as a screen shows it: "1.096800" is "1,0968". */
export function formatFxRate(rate: string): string {
  // The zeros after the last digit of the fraction go; a rate always comes with its six decimals.
  return rate.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '').replace('.', ',');
}

/** A choice of „Курс“ of a note. */
export interface RateChoice {
  readonly value: RateBasis;
  readonly label: string;
}

/**
 * What „Курс“ offers in the form of a note to an invoice in another currency: the rate its invoice was issued with,
 * named with its day, and the one for the date of the note. Null for every other document: it has no such choice.
 */
export function rateChoicesOf(document: Pick<SalesDocument, 'invoiceRate'>): readonly RateChoice[] | null {
  const { invoiceRate } = document;
  if (invoiceRate === null) return null;
  return [
    { value: 'invoice', label: t('invoices.rate.invoice', { rate: formatFxRate(invoiceRate.rate), date: formatDate(invoiceRate.rateDate) }) },
    { value: 'tax_event_date', label: t('invoices.rate.noteDate') },
  ];
}

/** The grounds the document carries no VAT by, each once, in the order of its treatments. */
export function groundsOf(vatBreakdown: SalesDocument['vatBreakdown']): readonly string[] {
  return [...new Set(vatBreakdown.flatMap((row) => (row.legalBasis === null ? [] : [row.legalBasis])))];
}

const TONE: Readonly<Record<SalesDocumentState, StatusTone>> = { draft: 'neutral', unpaid: 'warning', overdue: 'error', paid: 'success', voided: 'error' };

/** The badge of a sales document by its state: „Чернова“ grey, „Неплатена“ yellow, „Просрочена“ and „Анулирана“ red, „Платена“ green. */
export function salesStateBadge(state: SalesDocumentState): { readonly tone: StatusTone; readonly label: string } {
  return { tone: TONE[state], label: t(`sales.state.${state}`) };
}

const KIND_NAMES: Readonly<Record<string, TextKey>> = {
  invoice: 'sales.kind.invoice',
  credit_note: 'sales.kind.credit_note',
  debit_note: 'sales.kind.debit_note',
  proforma: 'sales.kind.proforma',
};
const KIND_MARKS: Readonly<Record<string, TextKey>> = {
  credit_note: 'sales.kindMark.credit_note',
  debit_note: 'sales.kindMark.debit_note',
  proforma: 'sales.kindMark.proforma',
};

/** The name of the kind of a sales document: „Фактура“, „Кредитно известие“, „Дебитно известие“, „Проформа“. */
export function salesKindName(kind: string): string {
  return t(KIND_NAMES[kind] ?? 'sales.kind.other');
}

const ISSUED_TOASTS: Readonly<Record<string, TextKey>> = {
  invoice: 'invoices.issuedToast.invoice',
  credit_note: 'invoices.issuedToast.credit_note',
  debit_note: 'invoices.issuedToast.debit_note',
  proforma: 'invoices.issuedToast.proforma',
};

/** What „Издай“ says when it is done, by the kind of the document: „Кредитно известие 0000000113 е издадено“. */
export function issuedToast(document: { readonly kind: string; readonly number: string }): string {
  return t(ISSUED_TOASTS[document.kind] ?? 'invoices.issuedToast.other', { number: document.number });
}

/** The mark after the number of a document that is not an invoice: „КИ“, „ДИ“, „ПФ“; null for an invoice. */
export function salesKindMark(kind: string): string | null {
  const key = KIND_MARKS[kind];
  return key === undefined ? null : t(key);
}

/** "0000000108" as "108": the number in a row of the register. */
export function shortNumber(number: string): string {
  return number.replace(/^0+(?=\d)/, '');
}

/**
 * What „Редактирай“ does in the panel of a document. A draft opens in its form. An issued document is never changed
 * (ЗДДС чл. 116): it is made void and a new one is made in its place, unless the api would refuse to make it void (an
 * invoice with an issued note). A void one gets a new document in its place while the api offers that. Null: no button.
 */
/**
 * What the panel of an issued invoice or proforma says of what was done of it and what is left, with the VAT: the
 * credit notes took and the debit notes added (ЗДДС чл. 115), or its invoices carry (чл. 25, ал. 7). Null for every
 * other document, and while nothing was done of it.
 */
export function balanceTextOf(document: Pick<SalesDocument, 'kind' | 'balance' | 'currency'>): string | null {
  const { balance } = document;
  if (balance === null || balance.doneCents === 0) return null;
  const sums = { done: formatMoney(balance.doneCents, document.currency), left: formatMoney(Math.max(balance.remainingCents, 0), document.currency) };
  return t(document.kind === 'proforma' ? 'sales.panel.invoiced' : 'sales.panel.credited', sums);
}

/**
 * „КИ“ of an issued invoice and „Фактура по нея“ of an issued proforma, while something is left of it: the api refuses
 * a credit note to an invoice credited in full and an invoice by a proforma invoiced in full.
 */
export function somethingLeft(document: Pick<SalesDocument, 'balance'>): boolean {
  return document.balance === null || document.balance.remainingCents > 0;
}

export function editOf(document: Pick<SalesDocument, 'status' | 'related' | 'replaceable'>): 'form' | 'voidAndReplace' | 'replace' | null {
  if (document.status === 'draft') return 'form';
  if (document.status === 'void') return document.replaceable ? 'replace' : null;
  const issuedNote = document.related.some((other) => other.relation === 'corrects' && other.state !== 'draft' && other.state !== 'voided');
  return issuedNote ? null : 'voidAndReplace';
}
