// PROTOTYPE, throwaway (branch prototype/faktura-za-prodazhba, never merged). The in-memory world of the sector
// „Фактура за продажба“: the documents (invoices, notes, proformas), the counterparties, the products and the two number
// sequences of each company. Nothing is saved; a reload keeps only the address. Every variant reads and changes the
// same world, so an invoice issued in 1 shows in 2 and 3. Money in whole cents, VAT once per rate (ADR-0006).
import { useSyncExternalStore } from 'react';
import type { UnitCode } from '@invoicely/shared';

export const TODAY = '2026-12-16';

export type Kind = 'invoice' | 'credit' | 'debit' | 'proforma';
export type Status = 'draft' | 'issued' | 'voided';
export type Currency = 'EUR' | 'USD';
export type PartyKind = 'bg' | 'eu' | 'world' | 'person';
export type PaymentMeans = 'transfer' | 'cash' | 'card';

export interface Party {
  readonly name: string;
  readonly kind: PartyKind;
  readonly country: string; // ISO alpha-2
  readonly city: string;
  readonly address: string;
  readonly eik?: string;
  readonly vat?: string; // with the country prefix: BG206123456, DE811234567
}

export interface Counterparty extends Party {
  readonly id: string;
  readonly companyId: string;
  readonly email?: string;
  // Where its data came from, as the picker shows it.
  readonly checkedIn?: 'ТР' | 'VIES';
}

export interface Product {
  readonly id: string;
  readonly companyId: string;
  readonly name: string;
  readonly unit: UnitCode;
  readonly active: boolean;
}

// The VAT treatments of a line: a rate or a ground for not charging VAT, with the code of EN 16931 (BT-151) and the
// text the invoice prints (BT-120).
export interface Treatment {
  readonly id: string;
  readonly short: string;
  readonly title: string;
  readonly rateBp: number;
  readonly category: 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O';
  readonly basis?: string;
  readonly needsVat?: boolean;
  readonly for: readonly PartyKind[];
}

export const TREATMENTS: readonly Treatment[] = [
  { id: 's20', short: '20%', title: '20 % ДДС', rateBp: 2000, category: 'S', for: ['bg', 'person', 'eu', 'world'] },
  { id: 's9', short: '9%', title: '9 % ДДС (настаняване)', rateBp: 900, category: 'S', for: ['bg', 'person'] },
  { id: 'icd', short: '0% ВОД', title: '0 %: вътреобщностна доставка на стоки', rateBp: 0, category: 'K', basis: 'чл. 53, ал. 1 ЗДДС', needsVat: true, for: ['eu'] },
  { id: 'rc', short: 'Обр. начисляване', title: 'Не се начислява: услуга за фирма от ЕС', rateBp: 0, category: 'AE', basis: 'чл. 21, ал. 2 ЗДДС, обратно начисляване', needsVat: true, for: ['eu'] },
  { id: 'export', short: '0% износ', title: '0 %: износ на стоки извън ЕС', rateBp: 0, category: 'G', basis: 'чл. 28 ЗДДС', for: ['world'] },
  { id: 'out', short: 'Извън ЕС', title: 'Не се начислява: услуга извън ЕС', rateBp: 0, category: 'O', basis: 'чл. 21, ал. 2 ЗДДС, място на изпълнение извън България', for: ['world'] },
  { id: 'exempt', short: 'Освободена', title: 'Освободена доставка', rateBp: 0, category: 'E', basis: 'чл. 45 ЗДДС', for: ['bg', 'person'] },
];

export const treatmentById = (id: string): Treatment => TREATMENTS.find((t) => t.id === id) ?? (TREATMENTS[0] as Treatment);

export const KIND_NAME: Record<Kind, string> = { invoice: 'Фактура', credit: 'Кредитно известие', debit: 'Дебитно известие', proforma: 'Проформа' };
export const MEANS_NAME: Record<PaymentMeans, string> = { transfer: 'По банка', cash: 'В брой', card: 'С карта' };
// BT-81, UNTDID 4461.
export const MEANS_CODE: Record<PaymentMeans, string> = { transfer: '30', cash: '10', card: '48' };

export interface Line {
  readonly id: string;
  readonly productId?: string | undefined;
  readonly description: string;
  readonly unit: UnitCode;
  readonly qty: number;
  readonly priceCents: number | null;
  readonly treatment: string;
  // A typed line becomes a product when the invoice is issued, unless the person declined it for this line.
  readonly saveProduct: boolean;
}

export interface Doc {
  readonly id: string;
  readonly companyId: string;
  readonly kind: Kind;
  readonly status: Status;
  readonly number: string;
  readonly issueDate: string;
  readonly taxDate: string;
  readonly dueDate?: string | undefined;
  readonly currency: Currency;
  readonly counterpartyId?: string | undefined;
  // The snapshot of the counterparty, taken when the document is issued.
  readonly buyer?: Party;
  readonly lines: readonly Line[];
  readonly paid: boolean;
  readonly paidOn?: string | undefined;
  readonly means: PaymentMeans;
  readonly orderRef?: string; // BT-13
  readonly buyerRef?: string; // BT-10
  readonly note?: string;
  readonly relatedId?: string; // a note → its invoice; an invoice → its proforma
  readonly reason?: string; // of a note, or of voiding
  readonly fillsGap?: boolean; // a voided number entered by hand to fill a gap
}

export interface World {
  readonly docs: readonly Doc[];
  readonly counterparties: readonly Counterparty[];
  readonly products: readonly Product[];
  // The first number of each sequence, from the old software (section „Номерация“).
  readonly starts: Readonly<Record<string, { invoice: string; proforma: string } | undefined>>;
}

// The BNB rate of a currency for a date, as EUR for one unit. Made up for the prototype.
export function bnbRate(currency: Currency, date: string): number | null {
  if (currency === 'EUR') return 1;
  if (date > TODAY) return null;
  return date < '2026-12-01' ? 0.9312 : 0.9187;
}

// The own company on the document (in the app: the data of the company, with the snapshot when issued).
const SUPPLIERS: Record<string, Party> = {
  'c-futurex': { name: 'Фючър Екс ЕООД', kind: 'bg', country: 'BG', city: 'София', address: 'ул. Шипка 12', eik: '206123456', vat: 'BG206123456' },
  'c-dimi': { name: 'Дими Консулт ООД', kind: 'bg', country: 'BG', city: 'Пловдив', address: 'бул. Руски 20', eik: '205987654' },
  'c-roza': { name: 'Бяла Роза ЕООД', kind: 'bg', country: 'BG', city: 'Казанлък', address: 'ул. Розова долина 5', eik: '131234567', vat: 'BG131234567' },
};
export const supplierOf = (companyId: string): Party => SUPPLIERS[companyId] ?? (SUPPLIERS['c-futurex'] as Party);
export const OWN_IBAN = 'BG80 BNBG 9661 1020 3456 78 · Банка ДСК';

let seq = 100;
const id = (p: string): string => `${p}-${String((seq += 1))}`;
export const newId = id;

const line = (description: string, unit: UnitCode, qty: number, price: number, treatment = 's20', productId?: string): Line => ({
  id: id('l'),
  description,
  unit,
  qty,
  priceCents: Math.round(price * 100),
  treatment,
  saveProduct: productId === undefined,
  ...(productId === undefined ? {} : { productId }),
});

function initialWorld(): World {
  const cp: Counterparty[] = [
    { id: 'cp-alfa', companyId: 'c-futurex', name: 'Алфа Софт ООД', kind: 'bg', country: 'BG', city: 'София', address: 'бул. Витоша 45', eik: '201234567', vat: 'BG201234567', checkedIn: 'ТР', email: 'office@alfasoft.bg' },
    { id: 'cp-pekarna', companyId: 'c-futurex', name: 'Пекарна Славейков ЕТ', kind: 'bg', country: 'BG', city: 'София', address: 'пл. Славейков 3', eik: '040567891', checkedIn: 'ТР' },
    { id: 'cp-nordwind', companyId: 'c-futurex', name: 'Nordwind Logistik GmbH', kind: 'eu', country: 'DE', city: 'Hamburg', address: 'Speicherstadt 7', vat: 'DE811234567', checkedIn: 'VIES' },
    { id: 'cp-acme', companyId: 'c-futurex', name: 'Acme Corp.', kind: 'world', country: 'US', city: 'Austin, TX', address: '500 Congress Ave' },
    { id: 'cp-ivan', companyId: 'c-futurex', name: 'Иван Георгиев', kind: 'person', country: 'BG', city: 'Пловдив', address: 'ул. Капитан Райчо 8' },
    { id: 'cp-hotel', companyId: 'c-roza', name: 'Хотел Розова долина АД', kind: 'bg', country: 'BG', city: 'Казанлък', address: 'ул. Искра 2', eik: '123456789', vat: 'BG123456789', checkedIn: 'ТР' },
  ];
  const pr: Product[] = [
    { id: 'p-dev', companyId: 'c-futurex', name: 'Разработка на софтуер', unit: 'HUR', active: true },
    { id: 'p-support', companyId: 'c-futurex', name: 'Абонаментна поддръжка', unit: 'MON', active: true },
    { id: 'p-hosting', companyId: 'c-futurex', name: 'Хостинг', unit: 'MON', active: true },
    { id: 'p-lic', companyId: 'c-futurex', name: 'Лиценз Invoicely Pro', unit: 'H87', active: true },
    { id: 'p-old', companyId: 'c-futurex', name: 'Консултация (стара цена)', unit: 'HUR', active: false },
    { id: 'p-oil', companyId: 'c-roza', name: 'Розово масло', unit: 'GRM', active: true },
  ];
  const base = { companyId: 'c-futurex', currency: 'EUR' as Currency, means: 'transfer' as PaymentMeans, paid: false };
  const snap = (cpId: string): Party => {
    const c = cp.find((x) => x.id === cpId) as Counterparty;
    return { name: c.name, kind: c.kind, country: c.country, city: c.city, address: c.address, ...(c.eik === undefined ? {} : { eik: c.eik }), ...(c.vat === undefined ? {} : { vat: c.vat }) };
  };
  const issued = (n: number, cpId: string, date: string, lines: Line[], extra: Partial<Doc> = {}): Doc => ({
    ...base,
    id: `d-${String(n)}`,
    kind: 'invoice',
    status: 'issued',
    number: String(n).padStart(10, '0'),
    issueDate: date,
    taxDate: date,
    dueDate: addDays(date, 14),
    counterpartyId: cpId,
    buyer: snap(cpId),
    lines,
    ...extra,
  });
  const docs: Doc[] = [
    issued(101, 'cp-alfa', '2026-11-03', [line('Абонаментна поддръжка, ноември', 'MON', 1, 450, 's20', 'p-support')], { paid: true, paidOn: '2026-11-10' }),
    issued(102, 'cp-pekarna', '2026-11-05', [line('Сайт и онлайн поръчки', 'H87', 1, 1200), line('Хостинг', 'MON', 12, 15, 's20', 'p-hosting')], { paid: true, paidOn: '2026-11-20' }),
    issued(103, 'cp-nordwind', '2026-11-12', [line('Software development', 'HUR', 64, 55, 'rc', 'p-dev')], { paid: true, paidOn: '2026-11-28', orderRef: 'PO-4471' }),
    issued(104, 'cp-acme', '2026-11-18', [line('Integration work, November', 'HUR', 40, 70, 'out', 'p-dev')], { currency: 'USD', paid: true, paidOn: '2026-12-02' }),
    issued(105, 'cp-alfa', '2026-11-25', [line('Лиценз Invoicely Pro', 'H87', 3, 0.33, 's20', 'p-lic'), line('Лиценз Invoicely Pro, допълнителен', 'H87', 3, 0.33, 's20', 'p-lic'), line('Лиценз Invoicely Pro, тестов', 'H87', 3, 0.33, 's20', 'p-lic')]),
    { ...issued(106, 'cp-pekarna', '2026-11-27', [line('Поправка на сайта', 'HUR', 3, 40, 's20', 'p-dev')]), status: 'voided', reason: 'Грешен контрагент' },
    issued(107, 'cp-alfa', '2026-12-01', [line('Абонаментна поддръжка, декември', 'MON', 1, 450, 's20', 'p-support'), line('Разработка на софтуер', 'HUR', 12, 45, 's20', 'p-dev')], { dueDate: '2026-12-08' }),
    // 0000000108 is a gap: the number was skipped in the old software.
    issued(109, 'cp-nordwind', '2026-12-04', [line('Server hardware (resale)', 'H87', 2, 1890, 'icd')], { orderRef: 'PO-4520' }),
    issued(110, 'cp-ivan', '2026-12-09', [line('Ремонт на лаптоп', 'H87', 1, 85)], { means: 'cash', paid: true, paidOn: '2026-12-09', dueDate: undefined }),
    {
      ...issued(111, 'cp-alfa', '2026-12-10', [line('Абонаментна поддръжка, ноември (отстъпка)', 'MON', 1, 50, 's20', 'p-support')]),
      kind: 'credit',
      relatedId: 'd-101',
      reason: 'Отстъпка за прекъсване на услугата',
    },
    {
      ...base,
      id: 'd-112',
      kind: 'invoice',
      status: 'draft',
      number: '0000000112',
      issueDate: TODAY,
      taxDate: TODAY,
      dueDate: addDays(TODAY, 14),
      counterpartyId: 'cp-acme',
      currency: 'USD',
      lines: [line('Integration work, December', 'HUR', 24, 70, 'out', 'p-dev')],
    },
    {
      ...base,
      id: 'pf-1',
      kind: 'proforma',
      status: 'issued',
      number: '0000000021',
      issueDate: '2026-12-11',
      taxDate: '2026-12-11',
      dueDate: '2026-12-18',
      counterpartyId: 'cp-pekarna',
      buyer: snap('cp-pekarna'),
      lines: [line('Нов модул за доставки', 'H87', 1, 2400), line('Обучение на персонала', 'HUR', 4, 40, 's20', 'p-dev')],
      note: 'Авансово плащане 50 %.',
    },
    {
      ...base,
      id: 'pf-0',
      kind: 'proforma',
      status: 'issued',
      number: '0000000020',
      issueDate: '2026-11-01',
      taxDate: '2026-11-01',
      counterpartyId: 'cp-alfa',
      buyer: snap('cp-alfa'),
      lines: [line('Абонаментна поддръжка, ноември', 'MON', 1, 450, 's20', 'p-support')],
      paid: true,
    },
    {
      ...base,
      id: 'r-1',
      companyId: 'c-roza',
      kind: 'invoice',
      status: 'issued',
      number: '0000004311',
      issueDate: '2026-12-02',
      taxDate: '2026-12-02',
      counterpartyId: 'cp-hotel',
      buyer: snap('cp-hotel'),
      lines: [line('Розово масло', 'GRM', 50, 9.8, 's20', 'p-oil')],
    },
  ];
  // The invoice 0000000101 came from the proforma 0000000020.
  const withLink = docs.map((d) => (d.id === 'd-101' ? { ...d, relatedId: 'pf-0' } : d));
  return {
    docs: withLink,
    counterparties: cp,
    products: pr,
    starts: { 'c-futurex': { invoice: '0000000101', proforma: '0000000020' }, 'c-roza': { invoice: '0000004311', proforma: '0000000001' } },
  };
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

let world: World = initialWorld();
const listeners = new Set<() => void>();

function set(next: World): void {
  world = next;
  for (const l of listeners) l();
}

export function useInvoiceWorld(): World {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => world,
  );
}

// --- Reading ----------------------------------------------------------------------------------------------------

export const docsOf = (w: World, companyId: string): readonly Doc[] =>
  w.docs.filter((d) => d.companyId === companyId).toSorted((a, b) => (a.issueDate === b.issueDate ? b.number.localeCompare(a.number) : b.issueDate.localeCompare(a.issueDate)));
export const docById = (w: World, docId: string | undefined): Doc | undefined => w.docs.find((d) => d.id === docId);
export const counterpartiesOf = (w: World, companyId: string): readonly Counterparty[] => w.counterparties.filter((c) => c.companyId === companyId);
export const counterpartyById = (w: World, cpId: string | undefined): Counterparty | undefined => w.counterparties.find((c) => c.id === cpId);
export const productsOf = (w: World, companyId: string): readonly Product[] => w.products.filter((p) => p.companyId === companyId);

// The party a document shows: its snapshot once issued, the counterparty of today while a draft.
export function partyOf(w: World, d: Doc): Party | undefined {
  return d.buyer ?? counterpartyById(w, d.counterpartyId);
}

const series = (k: Kind): 'invoice' | 'proforma' => (k === 'proforma' ? 'proforma' : 'invoice');

// ADR-0001: the biggest number of the sequence plus one, drafts included.
export function nextNumber(w: World, companyId: string, kind: Kind): string {
  const s = series(kind);
  const nums = w.docs.filter((d) => d.companyId === companyId && series(d.kind) === s).map((d) => Number(d.number));
  const start = Number(w.starts[companyId]?.[s] ?? '1');
  return String(nums.length === 0 ? start : Math.max(...nums) + 1).padStart(10, '0');
}

// The numbers of the sequence of invoices and notes that no document carries, from the first one.
export function gapsOf(w: World, companyId: string): readonly string[] {
  const nums = new Set(w.docs.filter((d) => d.companyId === companyId && d.kind !== 'proforma').map((d) => Number(d.number)));
  if (nums.size === 0) return [];
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const out: string[] = [];
  for (let n = lo; n <= hi; n += 1) if (!nums.has(n)) out.push(String(n).padStart(10, '0'));
  return out;
}

export function numberTaken(w: World, d: Doc, number: string): boolean {
  return w.docs.some((x) => x.id !== d.id && x.companyId === d.companyId && series(x.kind) === series(d.kind) && x.number === number);
}

export interface RateSum {
  readonly treatment: Treatment;
  readonly base: number;
  readonly vat: number;
}

export interface Totals {
  readonly byRate: readonly RateSum[];
  readonly base: number;
  readonly vat: number;
  readonly total: number;
  readonly rate: number | null;
  readonly totalEur: number | null;
  readonly vatEur: number | null;
}

export const lineNet = (l: Line): number => (l.priceCents === null ? 0 : Math.round(l.qty * l.priceCents));

// ADR-0006: the base per treatment is the sum of the lines, the VAT is counted once on it.
export function totalsOf(d: Doc): Totals {
  const map = new Map<string, number>();
  for (const l of d.lines) map.set(l.treatment, (map.get(l.treatment) ?? 0) + lineNet(l));
  const byRate = [...map.entries()].map(([t, b]) => {
    const treatment = treatmentById(t);
    return { treatment, base: b, vat: Math.round((b * treatment.rateBp) / 10000) };
  });
  const base = byRate.reduce((s, r) => s + r.base, 0);
  const vat = byRate.reduce((s, r) => s + r.vat, 0);
  const rate = bnbRate(d.currency, d.taxDate);
  return {
    byRate,
    base,
    vat,
    total: base + vat,
    rate,
    totalEur: rate === null ? null : Math.round((base + vat) * rate),
    vatEur: rate === null ? null : Math.round(vat * rate),
  };
}

export const isOverdue = (d: Doc): boolean => d.status === 'issued' && d.kind !== 'proforma' && !d.paid && d.dueDate !== undefined && d.dueDate < TODAY;

// What stops a draft from being issued, each with the field it belongs to.
export interface Problem {
  readonly field: string;
  readonly text: string;
}

export function problemsOf(w: World, d: Doc): readonly Problem[] {
  const out: Problem[] = [];
  const cp = counterpartyById(w, d.counterpartyId);
  if (cp === undefined) out.push({ field: 'counterparty', text: 'Избери контрагент.' });
  if (!/^\d{10}$/.test(d.number)) out.push({ field: 'number', text: 'Номерът е десет цифри.' });
  else if (numberTaken(w, d, d.number)) out.push({ field: 'number', text: `Номер ${d.number} вече е зает.` });
  if (d.lines.length === 0) out.push({ field: 'lines', text: 'Добави поне един ред.' });
  d.lines.forEach((l, i) => {
    if (l.description.trim() === '') out.push({ field: `line-${l.id}`, text: `Ред ${String(i + 1)}: какво се продава?` });
    if (l.priceCents === null) out.push({ field: `line-${l.id}`, text: `Ред ${String(i + 1)}: липсва цена.` });
    if (!(l.qty > 0)) out.push({ field: `line-${l.id}`, text: `Ред ${String(i + 1)}: количеството е над нула.` });
    const t = treatmentById(l.treatment);
    if (cp !== undefined && t.needsVat === true && cp.vat === undefined) out.push({ field: `line-${l.id}`, text: `Ред ${String(i + 1)}: „${t.short}“ иска ДДС номер на контрагента.` });
    if (cp !== undefined && !t.for.includes(cp.kind)) out.push({ field: `line-${l.id}`, text: `Ред ${String(i + 1)}: „${t.short}“ не е за ${PARTY_KIND_NAME[cp.kind].toLowerCase()}.` });
  });
  if (bnbRate(d.currency, d.taxDate) === null) out.push({ field: 'currency', text: 'Курсът на БНБ за датата на данъчното събитие още не е обявен.' });
  if ((d.kind === 'credit' || d.kind === 'debit') && (d.reason ?? '').trim() === '') out.push({ field: 'reason', text: 'Напиши основанието за известието.' });
  return out;
}

export const PARTY_KIND_NAME: Record<PartyKind, string> = { bg: 'Фирма от България', eu: 'Фирма от ЕС', world: 'Фирма извън ЕС', person: 'Физическо лице' };

// The treatment a new line starts with for a counterparty: 20 %, or the ground for not charging VAT abroad.
export function defaultTreatment(kind: PartyKind | undefined): string {
  if (kind === 'eu') return 'rc';
  if (kind === 'world') return 'out';
  return 's20';
}

// Made-up registers: the ТР by ЕИК, VIES by a VAT number of another EU country.
export function lookup(query: string): Party | null {
  const q = query.replace(/\s/g, '').toUpperCase();
  if (/^\d{9}$/.test(q) || /^BG\d{9}$/.test(q)) {
    const eik = q.replace('BG', '');
    return { name: 'Бета Трейд ЕООД', kind: 'bg', country: 'BG', city: 'Варна', address: 'бул. Приморски 101', eik, vat: `BG${eik}` };
  }
  if (/^(FR|IT|NL|AT|RO|GR|DE|ES|PL)[0-9A-Z]{8,12}$/.test(q)) {
    return { name: 'Lumière Studio SARL', kind: 'eu', country: q.slice(0, 2), city: 'Lyon', address: '14 Rue de la République', vat: q };
  }
  return null;
}

// --- Changing ---------------------------------------------------------------------------------------------------

function patchDoc(docId: string, f: (d: Doc) => Doc): void {
  set({ ...world, docs: world.docs.map((d) => (d.id === docId ? f(d) : d)) });
}

export function blankLine(treatment: string): Line {
  return { id: id('l'), description: '', unit: 'H87', qty: 1, priceCents: null, treatment, saveProduct: true };
}

export const actions = {
  reset(): void {
    set(initialWorld());
  },
  newDraft(companyId: string, kind: Kind = 'invoice', from?: Partial<Doc>): string {
    const docId = id('d');
    const doc: Doc = {
      id: docId,
      companyId,
      kind,
      status: 'draft',
      number: nextNumber(world, companyId, kind),
      issueDate: TODAY,
      taxDate: TODAY,
      dueDate: addDays(TODAY, kind === 'proforma' ? 7 : 14),
      currency: 'EUR',
      lines: [blankLine('s20')],
      paid: false,
      means: 'transfer',
      ...from,
    };
    set({ ...world, docs: [...world.docs, doc] });
    return docId;
  },
  update(docId: string, patch: Partial<Doc>): void {
    patchDoc(docId, (d) => ({ ...d, ...patch }));
  },
  setCounterparty(docId: string, cpId: string): void {
    const cp = counterpartyById(world, cpId);
    patchDoc(docId, (d) => ({
      ...d,
      counterpartyId: cpId,
      currency: cp?.kind === 'world' ? 'USD' : d.currency,
      // Untouched lines follow the counterparty: abroad they start without VAT and with its ground.
      lines: d.lines.map((l) => (l.priceCents === null && l.description === '' ? { ...l, treatment: defaultTreatment(cp?.kind) } : !treatmentById(l.treatment).for.includes(cp?.kind ?? 'bg') ? { ...l, treatment: defaultTreatment(cp?.kind) } : l)),
    }));
  },
  updateLine(docId: string, lineId: string, patch: Partial<Line>): void {
    patchDoc(docId, (d) => ({ ...d, lines: d.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)) }));
  },
  pickProduct(docId: string, lineId: string, p: Product): void {
    patchDoc(docId, (d) => ({ ...d, lines: d.lines.map((l) => (l.id === lineId ? { ...l, productId: p.id, description: p.name, unit: p.unit, saveProduct: false } : l)) }));
  },
  addLine(docId: string): void {
    patchDoc(docId, (d) => ({ ...d, lines: [...d.lines, blankLine(defaultTreatment(counterpartyById(world, d.counterpartyId)?.kind))] }));
  },
  removeLine(docId: string, lineId: string): void {
    patchDoc(docId, (d) => ({ ...d, lines: d.lines.filter((l) => l.id !== lineId) }));
  },
  // A draft is issued: the snapshot of the parties is taken, the typed lines become products.
  issue(docId: string): void {
    const d = docById(world, docId);
    if (d === undefined) return;
    const cp = counterpartyById(world, d.counterpartyId);
    const newProducts: Product[] = d.lines
      .filter((l) => l.productId === undefined && l.saveProduct && l.description.trim() !== '')
      .map((l) => ({ id: id('p'), companyId: d.companyId, name: l.description.trim(), unit: l.unit, active: true }));
    set({
      ...world,
      products: [...world.products, ...newProducts],
      docs: world.docs.map((x) =>
        x.id !== docId
          ? x
          : {
              ...x,
              status: 'issued',
              ...(cp === undefined ? {} : { buyer: { name: cp.name, kind: cp.kind, country: cp.country, city: cp.city, address: cp.address, ...(cp.eik === undefined ? {} : { eik: cp.eik }), ...(cp.vat === undefined ? {} : { vat: cp.vat }) } }),
            },
      ),
    });
  },
  removeDraft(docId: string): void {
    set({ ...world, docs: world.docs.filter((d) => d.id !== docId) });
  },
  voidDoc(docId: string, reason: string): void {
    patchDoc(docId, (d) => ({ ...d, status: 'voided', reason }));
  },
  setPaid(docId: string, paid: boolean): void {
    patchDoc(docId, (d) => ({ ...d, paid, ...(paid ? { paidOn: TODAY } : { paidOn: undefined }) }));
  },
  // A credit or debit note to an issued invoice: a draft in the same sequence, with the lines of the invoice.
  noteFor(docId: string, kind: 'credit' | 'debit'): string | undefined {
    const d = docById(world, docId);
    if (d === undefined) return undefined;
    return actions.newDraft(d.companyId, kind, {
      counterpartyId: d.counterpartyId,
      currency: d.currency,
      relatedId: d.id,
      means: d.means,
      lines: kind === 'credit' ? d.lines.map((l) => ({ ...l, id: id('l') })) : [blankLine(d.lines[0]?.treatment ?? 's20')],
      reason: '',
    });
  },
  invoiceFromProforma(docId: string): string | undefined {
    const d = docById(world, docId);
    if (d === undefined) return undefined;
    return actions.newDraft(d.companyId, 'invoice', {
      counterpartyId: d.counterpartyId,
      currency: d.currency,
      relatedId: d.id,
      means: d.means,
      lines: d.lines.map((l) => ({ ...l, id: id('l') })),
    });
  },
  // ADR-0001: a gap is filled by hand with a voided number.
  voidNumber(companyId: string, number: string): void {
    const doc: Doc = { id: id('d'), companyId, kind: 'invoice', status: 'voided', number, issueDate: TODAY, taxDate: TODAY, currency: 'EUR', lines: [], paid: false, means: 'transfer', reason: 'Анулиран номер, запълва пропуск', fillsGap: true };
    set({ ...world, docs: [...world.docs, doc] });
  },
  addCounterparty(companyId: string, p: Party & { checkedIn?: 'ТР' | 'VIES' }): string {
    const cpId = id('cp');
    set({ ...world, counterparties: [...world.counterparties, { ...p, id: cpId, companyId }] });
    return cpId;
  },
  setProductActive(productId: string, active: boolean): void {
    set({ ...world, products: world.products.map((p) => (p.id === productId ? { ...p, active } : p)) });
  },
  setStart(companyId: string, s: 'invoice' | 'proforma', number: string): void {
    const cur = world.starts[companyId] ?? { invoice: '0000000001', proforma: '0000000001' };
    set({ ...world, starts: { ...world.starts, [companyId]: { ...cur, [s]: number } } });
  },
};
