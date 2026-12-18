// PROTOTYPE, throwaway: the data of the sector „Контиране и сметкоплан“ in memory. Фирма А ЕООД, декември 2026: the
// individual chart of accounts (built on the old national chart, with the SAF-T code of НАП next to each account), the
// opening balances on 1.12.2026, the posted entries of December and the documents still waiting for their posting with
// the entry Invoicely proposes. Posting a document here adds its entry, so the journal and the turnover sheet change
// with it. Nothing is saved: a reload starts over.
import { useSyncExternalStore } from 'react';

export type Side = 'D' | 'K';
export type AccountKind = 'A' | 'P' | 'AP';

export interface Account {
  readonly code: string;
  /** The synthetic account of an analytical one ("602" of "602-01"); none for a synthetic account. */
  readonly parent?: string;
  readonly name: string;
  readonly kind: AccountKind;
  /** The account of НАП's nomenclature it goes to in SAF-T (PROTOTYPE: illustrative except 601xx/602xx). */
  readonly saft: string;
  /** The analytics kept on the account as a dimension, not as sub-accounts. */
  readonly analytics?: 'контрагент' | 'банкова сметка' | 'актив';
  /** Set by the person, not in the template. */
  readonly own?: boolean;
}

export const CLASSES: readonly { readonly no: number; readonly name: string }[] = [
  { no: 1, name: 'Сметки за капитал' },
  { no: 2, name: 'Сметки за дълготрайни активи' },
  { no: 3, name: 'Сметки за материални запаси' },
  { no: 4, name: 'Сметки за разчети' },
  { no: 5, name: 'Финансови сметки' },
  { no: 6, name: 'Сметки за разходи' },
  { no: 7, name: 'Сметки за приходи' },
];

export const ACCOUNTS: readonly Account[] = [
  { code: '101', name: 'Основен капитал', kind: 'P', saft: '101' },
  { code: '122', name: 'Неразпределена печалба', kind: 'P', saft: '122' },
  { code: '123', name: 'Печалби и загуби от текущата година', kind: 'AP', saft: '123' },
  { code: '203', name: 'Машини, оборудване и компютърна техника', kind: 'A', saft: '203', analytics: 'актив' },
  { code: '241', name: 'Амортизация на дълготрайните материални активи', kind: 'P', saft: '241' },
  { code: '302', name: 'Материали', kind: 'A', saft: '302' },
  { code: '304', name: 'Стоки', kind: 'A', saft: '304' },
  { code: '401', name: 'Доставчици', kind: 'AP', saft: '401', analytics: 'контрагент' },
  { code: '411', name: 'Клиенти', kind: 'AP', saft: '411', analytics: 'контрагент' },
  { code: '421', name: 'Персонал', kind: 'P', saft: '421' },
  { code: '453', name: 'Разчети по ДДС', kind: 'AP', saft: '453' },
  { code: '4531', parent: '453', name: 'ДДС за покупките', kind: 'A', saft: '4531' },
  { code: '4532', parent: '453', name: 'ДДС за продажбите', kind: 'P', saft: '4532' },
  { code: '4538', parent: '453', name: 'ДДС за внасяне', kind: 'P', saft: '4538' },
  { code: '4539', parent: '453', name: 'ДДС за възстановяване', kind: 'A', saft: '4539' },
  { code: '501', name: 'Каса', kind: 'A', saft: '501' },
  { code: '503', name: 'Разплащателни сметки', kind: 'A', saft: '503', analytics: 'банкова сметка' },
  { code: '601', name: 'Разходи за материали', kind: 'A', saft: '601' },
  { code: '601-01', parent: '601', name: 'Ток, вода, консумативи за офиса', kind: 'A', saft: '60104' },
  { code: '601-02', parent: '601', name: 'Горива', kind: 'A', saft: '60103', own: true },
  { code: '602', name: 'Разходи за външни услуги', kind: 'A', saft: '602' },
  { code: '602-01', parent: '602', name: 'Наем', kind: 'A', saft: '60202' },
  { code: '602-02', parent: '602', name: 'Счетоводни и правни услуги', kind: 'A', saft: '60206' },
  { code: '602-03', parent: '602', name: 'Софтуер и абонаменти', kind: 'A', saft: '60205' },
  { code: '602-04', parent: '602', name: 'Телефон и интернет', kind: 'A', saft: '60207' },
  { code: '603', name: 'Разходи за амортизация', kind: 'A', saft: '603' },
  { code: '604', name: 'Разходи за заплати', kind: 'A', saft: '604' },
  { code: '609', name: 'Други разходи', kind: 'A', saft: '609' },
  { code: '624', name: 'Разходи от валутни операции', kind: 'A', saft: '624' },
  { code: '702', name: 'Приходи от продажби на стоки', kind: 'P', saft: '702' },
  { code: '703', name: 'Приходи от продажби на услуги', kind: 'P', saft: '703' },
  { code: '724', name: 'Приходи от валутни операции', kind: 'P', saft: '724' },
];

export function account(code: string): Account | undefined {
  return ACCOUNTS.find((a) => a.code === code);
}
export function accountName(code: string): string {
  return account(code)?.name ?? code;
}
/** The accounts entries are made on: the analytical ones, and the synthetic ones without analytical accounts. */
export const POSTABLE = ACCOUNTS.filter((a) => !ACCOUNTS.some((b) => b.parent === a.code));
export const KIND_NAME: Record<AccountKind, string> = { A: 'активна', P: 'пасивна', AP: 'активно-пасивна' };

export interface Line {
  readonly side: Side;
  readonly account: string;
  /** The counterparty, bank account or asset of an account with analytics. */
  readonly analytic?: string;
  readonly cents: number;
  /** Why Invoicely chose the account (only in proposals). */
  readonly why?: string;
}

export type Source = 'sale' | 'expense' | 'manual';

export interface Entry {
  readonly no: number;
  readonly date: string;
  readonly source: Source;
  /** The document: "Фактура 0000000041", or the base of a manual entry. */
  readonly document: string;
  readonly counterparty?: string;
  readonly text: string;
  readonly lines: readonly Line[];
  readonly by: string;
  /** How it came: proposed and approved, posted by itself, or written by hand. */
  readonly how: 'approved' | 'auto' | 'manual';
  /** The entry this one reverses (red storno). */
  readonly reverses?: number;
}

export interface WaitingDocument {
  readonly id: string;
  readonly source: 'sale' | 'expense';
  readonly date: string;
  readonly document: string;
  readonly counterparty: string;
  readonly text: string;
  readonly grossCents: number;
  readonly currency?: string;
  readonly proposal: readonly Line[];
  /** What the person must decide or know before posting; none when the proposal is plain. */
  readonly question?: string;
  readonly note?: string;
}

// The balances on 1.12.2026: the accounts of the result carry the turnover of January–November.
export const OPENING: readonly { readonly account: string; readonly analytic?: string; readonly side: Side; readonly cents: number }[] = [
  { account: '101', side: 'K', cents: 500_000 },
  { account: '122', side: 'K', cents: 1_200_000 },
  { account: '203', analytic: 'Сървър Dell PowerEdge', side: 'D', cents: 480_000 },
  { account: '241', side: 'K', cents: 120_000 },
  { account: '401', analytic: '„Офис Парк“ ЕООД', side: 'K', cents: 120_000 },
  { account: '401', analytic: '„ЕВН България Електроснабдяване“ ЕАД', side: 'K', cents: 25_000 },
  { account: '411', analytic: '„Делта Строй“ АД', side: 'D', cents: 360_000 },
  { account: '4538', side: 'K', cents: 115_000 },
  { account: '501', side: 'D', cents: 35_000 },
  { account: '503', analytic: 'УниКредит Булбанк, EUR', side: 'D', cents: 1_845_000 },
  { account: '601-01', side: 'D', cents: 210_000 },
  { account: '602-01', side: 'D', cents: 1_100_000 },
  { account: '602-02', side: 'D', cents: 330_000 },
  { account: '602-03', side: 'D', cents: 55_000 },
  { account: '703', side: 'K', cents: 2_335_000 },
];

const D = (account: string, cents: number, analytic?: string, why?: string): Line => ({ side: 'D', account, cents, ...(analytic ? { analytic } : {}), ...(why ? { why } : {}) });
const K = (account: string, cents: number, analytic?: string, why?: string): Line => ({ side: 'K', account, cents, ...(analytic ? { analytic } : {}), ...(why ? { why } : {}) });

const BETA = '„Бета Трейд“ ООД';
const EVN = '„ЕВН България Електроснабдяване“ ЕАД';
const OFFICE = '„Офис Парк“ ЕООД';
const BANK = 'УниКредит Булбанк, EUR';

const ENTRIES: Entry[] = [
  { no: 1, date: '2026-12-02', source: 'sale', document: 'Фактура 0000000041', counterparty: BETA, text: 'Консултантски услуги, ноември', by: 'Мария Тестова', how: 'approved', lines: [D('411', 240_000, BETA), K('703', 200_000), K('4532', 40_000)] },
  { no: 2, date: '2026-12-03', source: 'expense', document: 'Фактура 1100223344', counterparty: EVN, text: 'Ел. енергия, ноември', by: 'Мария Тестова', how: 'approved', lines: [D('601-01', 20_000), D('4531', 4_000), K('401', 24_000, EVN)] },
  { no: 3, date: '2026-12-04', source: 'expense', document: 'Фактура 0000004512', counterparty: OFFICE, text: 'Наем на офис, декември', by: 'Мария Тестова', how: 'approved', lines: [D('602-01', 100_000), D('4531', 20_000), K('401', 120_000, OFFICE)] },
  { no: 4, date: '2026-12-05', source: 'manual', document: 'Банково извлечение 05.12', counterparty: OFFICE, text: 'Платен наем за ноември', by: 'Мария Тестова', how: 'manual', lines: [D('401', 120_000, OFFICE), K('503', 120_000, BANK)] },
  { no: 5, date: '2026-12-05', source: 'sale', document: 'Фактура 0000000042', counterparty: 'Nordic Solutions AB', text: 'Внедряване на софтуер, без ДДС: чл. 21, ал. 2 ЗДДС', by: 'Мария Тестова', how: 'approved', lines: [D('411', 150_000, 'Nordic Solutions AB'), K('703', 150_000)] },
  { no: 6, date: '2026-12-08', source: 'manual', document: 'Банково извлечение 08.12', counterparty: EVN, text: 'Платен ток за октомври', by: 'Мария Тестова', how: 'manual', lines: [D('401', 25_000, EVN), K('503', 25_000, BANK)] },
  { no: 7, date: '2026-12-10', source: 'sale', document: 'Кредитно известие 0000000043', counterparty: BETA, text: 'Отстъпка към фактура 0000000041', by: 'Мария Тестова', how: 'approved', lines: [D('411', -60_000, BETA), K('703', -50_000), K('4532', -10_000)] },
  { no: 8, date: '2026-12-12', source: 'manual', document: 'Банково извлечение 12.12', counterparty: '„Делта Строй“ АД', text: 'Получено плащане по фактура 0000000039', by: 'Мария Тестова', how: 'manual', lines: [D('503', 360_000, BANK), K('411', 360_000, '„Делта Строй“ АД')] },
  { no: 9, date: '2026-12-14', source: 'manual', document: 'Банково извлечение 14.12', text: 'Платен ДДС за ноември', by: 'Мария Тестова', how: 'manual', lines: [D('4538', 115_000), K('503', 115_000, BANK)] },
];

const WAITING: WaitingDocument[] = [
  {
    id: 's44', source: 'sale', date: '2026-12-15', document: 'Фактура 0000000044', counterparty: '„Гама Консулт“ ЕООД', text: 'Абонаментна поддръжка, 1 000,00 USD', grossCents: 114_286, currency: 'USD',
    proposal: [D('411', 114_286, '„Гама Консулт“ ЕООД', 'контрагентът'), K('703', 95_238, undefined, 'продуктът „Абонаментна поддръжка“ е услуга'), K('4532', 19_048, undefined, 'ДДС 20 %')],
    note: 'В евро по курса на ЕЦБ за 15.12.2026: 1 € = 1,0500 USD.',
  },
  {
    id: 's45', source: 'sale', date: '2026-12-18', document: 'Фактура 0000000045', counterparty: '„Делта Строй“ АД', text: 'Консултантски услуги, декември', grossCents: 96_000,
    proposal: [D('411', 96_000, '„Делта Строй“ АД', 'контрагентът'), K('703', 80_000, undefined, 'продуктът „Консултантски услуги“ е услуга'), K('4532', 16_000, undefined, 'ДДС 20 %')],
  },
  {
    id: 'e3', source: 'expense', date: '2026-12-09', document: 'Фактура 0000000918', counterparty: '„Счетоводна кантора Иванова“ ЕООД', text: 'Счетоводно обслужване и абонамент за софтуер', grossCents: 42_000,
    proposal: [D('602-02', 30_000, undefined, 'като предишните разходи от този доставчик'), D('602-03', 5_000, undefined, 'AI: „абонамент за софтуер“'), D('4531', 7_000, undefined, 'ДДС 20 %, пълен данъчен кредит'), K('401', 42_000, '„Счетоводна кантора Иванова“ ЕООД', 'доставчикът')],
  },
  {
    id: 'e4', source: 'expense', date: '2026-12-11', document: 'Фактура 5123987744', counterparty: 'Google Ireland Ltd', text: 'Google Workspace, декември', grossCents: 3_000,
    proposal: [D('602-03', 3_000, undefined, 'като предишните разходи от този доставчик'), K('401', 3_000, 'Google Ireland Ltd', 'доставчикът'), D('4531', 600, undefined, 'обратно начисляване: протокол по чл. 117 ЗДДС'), K('4532', 600, undefined, 'обратно начисляване: протокол по чл. 117 ЗДДС')],
    note: 'Обратно начисляване: ДДС-то влиза и в продажбите, и в покупките с протокол по чл. 117 ЗДДС.',
  },
  {
    id: 'e5', source: 'expense', date: '2026-12-16', document: 'Фактура 2200417788', counterparty: '„Шел България“ ЕАД', text: 'Гориво', grossCents: 9_600,
    proposal: [D('601-02', 9_600, undefined, 'AI: „дизел“'), K('401', 9_600, '„Шел България“ ЕАД', 'доставчикът')],
    question: 'Горивото е за лек автомобил без право на данъчен кредит, затова ДДС-то (16,00 €) влиза в разхода. Вярно ли е?',
  },
  {
    id: 'e6', source: 'expense', date: '2026-12-17', document: 'Фактура 0000771203', counterparty: '„Техномаркет“ ЕООД', text: 'Лаптоп Lenovo ThinkPad', grossCents: 180_000,
    proposal: [D('203', 150_000, 'Лаптоп Lenovo ThinkPad', 'над прага на същественост от 700 €: дълготраен актив'), D('4531', 30_000, undefined, 'ДДС 20 %, пълен данъчен кредит'), K('401', 180_000, '„Техномаркет“ ЕООД', 'доставчикът')],
    question: 'Лаптопът е над прага на същественост (700 €) и става дълготраен актив. Или е разход за материали (601)?',
  },
];

// The store: one copy for every screen of the prototype.
interface State {
  readonly entries: readonly Entry[];
  readonly waiting: readonly WaitingDocument[];
}
let state: State = { entries: ENTRIES, waiting: WAITING };
const listeners = new Set<() => void>();
function set(next: State): void {
  state = next;
  for (const l of listeners) l();
}
export function useBooks(): State {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

/** Posts a waiting document with these lines (the proposal, or the person's change of it). */
export function post(id: string, lines: readonly Line[], how: Entry['how'] = 'approved'): void {
  const doc = state.waiting.find((d) => d.id === id);
  if (doc === undefined) return;
  const no = Math.max(0, ...state.entries.map((e) => e.no)) + 1;
  const entry: Entry = { no, date: doc.date, source: doc.source, document: doc.document, counterparty: doc.counterparty, text: doc.text, by: how === 'auto' ? 'Invoicely' : 'Мария Тестова', how, lines: lines.map((l) => ({ side: l.side, account: l.account, cents: l.cents, ...(l.analytic !== undefined ? { analytic: l.analytic } : {}) })) };
  set({ entries: [...state.entries, entry].sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no), waiting: state.waiting.filter((d) => d.id !== id) });
}

/** A manual entry. */
export function addManual(entry: Omit<Entry, 'no' | 'by' | 'how' | 'source'>): void {
  const no = Math.max(0, ...state.entries.map((e) => e.no)) + 1;
  const full: Entry = { ...entry, no, by: 'Мария Тестова', how: 'manual', source: 'manual' };
  set({ ...state, entries: [...state.entries, full].sort((a, b) => a.date.localeCompare(b.date) || a.no - b.no) });
}

/** Reverses an entry with red storno: the same lines with minus. A posted entry is never changed. */
export function reverse(no: number): void {
  const e = state.entries.find((x) => x.no === no);
  if (e === undefined) return;
  const next = Math.max(0, ...state.entries.map((x) => x.no)) + 1;
  set({ ...state, entries: [...state.entries, { ...e, no: next, date: '2026-12-18', text: `Сторно на статия ${String(no)}`, how: 'manual', by: 'Мария Тестова', reverses: no, lines: e.lines.map((l) => ({ ...l, cents: -l.cents })) }] });
}

export function isBalanced(lines: readonly Line[]): boolean {
  return sum(lines, 'D') === sum(lines, 'K');
}
export function sum(lines: readonly Line[], side: Side): number {
  return lines.filter((l) => l.side === side).reduce((s, l) => s + l.cents, 0);
}

export interface TurnoverRow {
  readonly code: string;
  readonly analytic?: string;
  readonly openD: number;
  readonly openK: number;
  readonly turnD: number;
  readonly turnK: number;
  readonly closeD: number;
  readonly closeK: number;
}

function row(code: string, analytic: string | undefined, openNet: number, turnD: number, turnK: number): TurnoverRow {
  const close = openNet + turnD - turnK;
  return { code, ...(analytic ? { analytic } : {}), openD: Math.max(openNet, 0), openK: Math.max(-openNet, 0), turnD, turnK, closeD: Math.max(close, 0), closeK: Math.max(-close, 0) };
}

/** The turnover sheet of December: per postable account, and per analytic where the account keeps analytics. */
export function turnover(entries: readonly Entry[], byAnalytic: boolean): readonly TurnoverRow[] {
  const keyOf = (accountCode: string, analytic?: string) => (byAnalytic && analytic ? `${accountCode}|${analytic}` : accountCode);
  const open = new Map<string, number>();
  const td = new Map<string, number>();
  const tk = new Map<string, number>();
  for (const o of OPENING) {
    const k = keyOf(o.account, o.analytic);
    open.set(k, (open.get(k) ?? 0) + (o.side === 'D' ? o.cents : -o.cents));
  }
  for (const e of entries)
    for (const l of e.lines) {
      const k = keyOf(l.account, l.analytic);
      const m = l.side === 'D' ? td : tk;
      m.set(k, (m.get(k) ?? 0) + l.cents);
    }
  const keys = [...new Set([...open.keys(), ...td.keys(), ...tk.keys()])];
  const order = (k: string) => ACCOUNTS.findIndex((a) => a.code === k.split('|')[0]);
  keys.sort((a, b) => order(a) - order(b) || a.localeCompare(b, 'bg'));
  return keys.map((k) => {
    const [code = k, analytic] = k.split('|');
    return row(code, analytic, open.get(k) ?? 0, td.get(k) ?? 0, tk.get(k) ?? 0);
  });
}

/** The rows summed up to their synthetic account ("602-01" into "602"). */
export function synthetic(rows: readonly TurnoverRow[]): readonly TurnoverRow[] {
  const by = new Map<string, { open: number; d: number; k: number }>();
  for (const r of rows) {
    const code = account(r.code)?.parent ?? r.code;
    const acc = by.get(code) ?? { open: 0, d: 0, k: 0 };
    by.set(code, { open: acc.open + r.openD - r.openK, d: acc.d + r.turnD, k: acc.k + r.turnK });
  }
  return [...by.entries()].map(([code, v]) => row(code, undefined, v.open, v.d, v.k));
}

export function totals(rows: readonly TurnoverRow[]): Omit<TurnoverRow, 'code'> {
  const s = (f: (r: TurnoverRow) => number) => rows.reduce((t, r) => t + f(r), 0);
  return { openD: s((r) => r.openD), openK: s((r) => r.openK), turnD: s((r) => r.turnD), turnK: s((r) => r.turnK), closeD: s((r) => r.closeD), closeK: s((r) => r.closeK) };
}

/** "2026-12-05" as "05.12.2026". */
export function date(iso: string): string {
  return `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}`;
}

/** Starts the prototype over: the entries and the waiting documents as on load. */
export function reset(): void {
  set({ entries: ENTRIES, waiting: WAITING });
}

/** The base, the VAT and the gross of a waiting document, read from its proposal. */
export function amountsOf(doc: WaitingDocument): { readonly base: number; readonly vat: number; readonly gross: number } {
  const vat = doc.proposal.filter((l) => l.account === (doc.source === 'sale' ? '4532' : '4531') && l.side === (doc.source === 'sale' ? 'K' : 'D')).reduce((s, l) => s + l.cents, 0);
  return { base: doc.grossCents - (doc.id === 'e4' ? 0 : vat), vat, gross: doc.grossCents };
}
