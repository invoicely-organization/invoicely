// PROTOTYPE, throwaway. The expenses of the prototype, in memory: a reload brings the first data back. Each expense
// has what is printed in its document (`printed`), what the scan read (`scanned`) and what the fields hold now
// (`values`). The errors and the warnings are computed from them (`problemsOf`), so a corrected field clears its own.
import { useSyncExternalStore } from 'react';

export type FieldId =
  | 'supplierName'
  | 'supplierEik'
  | 'supplierVat'
  | 'supplierCountry'
  | 'kind'
  | 'number'
  | 'issuedOn'
  | 'taxEventOn'
  | 'receivedOn'
  | 'description'
  | 'currency'
  | 'base0'
  | 'vat0'
  | 'base1'
  | 'vat1'
  | 'total';

export type Values = Readonly<Record<FieldId, string>>;
export type Severity = 'error' | 'warning';
export type Status = 'scanning' | 'awaiting' | 'confirmed' | 'rejected';

/** A note of the scan to a field, or to the whole expense (`field: null`). */
interface ScanNote {
  readonly id: string;
  readonly field: FieldId | null;
  readonly severity: Severity;
  readonly text: string;
  /** The values the scan hesitates between: one click picks one. */
  readonly options?: readonly string[];
  /** The text of the error while the field is empty (a field the scan could not read). */
  readonly whenEmpty?: boolean;
}

export interface Problem {
  readonly id: string;
  readonly field: FieldId | null;
  readonly severity: Severity;
  readonly text: string;
  readonly options?: readonly string[];
  /** The fields to show for fixing it (the sums: every rate line and the total). */
  readonly fields: readonly FieldId[];
  /** Only a rejection settles it. */
  readonly rejectOnly?: boolean;
}

interface Printed {
  readonly lang: 'bg' | 'en';
  readonly address: string;
  readonly recipient: { readonly name: string; readonly eik: string; readonly vat: string };
  readonly items: readonly { readonly name: string; readonly qty: string; readonly sum: string }[];
  readonly footer: string;
  /** The field the photo does not show well: `hard` cannot be read at all. */
  readonly smudge?: { readonly field: FieldId; readonly hard: boolean };
}

export interface Expense {
  readonly id: string;
  readonly file: { readonly name: string; readonly kind: 'photo' | 'pdf' };
  readonly status: Status;
  readonly uploaded: string;
  /** The labels of the rate lines: one or two. */
  readonly rates: readonly string[];
  /** What is printed in the document. */
  readonly truth: Values;
  readonly printed: Printed;
  /** What the scan put in the fields. */
  readonly scanned: Values;
  readonly values: Values;
  readonly notes: readonly ScanNote[];
  /** The result of the supplier check, one line. */
  readonly supplierCheck: string;
  /** The amount in euro of a document in another currency, one line. */
  readonly fxLine?: string;
  readonly acked: readonly string[];
  readonly rejectReason?: string;
}

export const FIELD_LABEL: Record<FieldId, string> = {
  supplierName: 'Доставчик',
  supplierEik: 'ЕИК',
  supplierVat: 'ДДС номер',
  supplierCountry: 'Държава',
  kind: 'Вид',
  number: 'Номер',
  issuedOn: 'Дата на издаване',
  taxEventOn: 'Дата на данъчното събитие',
  receivedOn: 'Дата на получаване',
  description: 'Описание',
  currency: 'Валута',
  base0: 'Основа',
  vat0: 'ДДС',
  base1: 'Основа',
  vat1: 'ДДС',
  total: 'Общо',
};

export const GROUPS: readonly { readonly title: string; readonly fields: readonly FieldId[] }[] = [
  { title: 'Доставчик', fields: ['supplierName', 'supplierEik', 'supplierVat', 'supplierCountry'] },
  { title: 'Документ', fields: ['kind', 'number', 'issuedOn', 'taxEventOn', 'receivedOn', 'description'] },
  { title: 'Суми', fields: ['currency', 'base0', 'vat0', 'base1', 'vat1', 'total'] },
];

/** The fields that are not printed in the document. */
export const NOT_PRINTED: readonly FieldId[] = ['receivedOn', 'description'];

const REQUIRED: readonly FieldId[] = ['supplierName', 'number', 'issuedOn', 'base0', 'total'];
export const REJECT_REASONS = ['Не е фактура', 'Дубликат', 'Не е на тази фирма', 'Друго'] as const;

export function labelOf(e: Expense, field: FieldId): string {
  const line = field === 'base0' || field === 'vat0' ? 0 : field === 'base1' || field === 'vat1' ? 1 : -1;
  return line === -1 ? FIELD_LABEL[field] : `${FIELD_LABEL[field]} · ${e.rates[line] ?? ''}`;
}

/** The fields of the expense: a document with one rate has no second rate line. */
export function fieldsOf(e: Expense, fields: readonly FieldId[]): readonly FieldId[] {
  return fields.filter((f) => (f !== 'base1' && f !== 'vat1') || e.rates.length > 1);
}

// "1 234,50" → 123450 cents; an empty or unreadable text is null.
export function cents(text: string): number | null {
  const clean = text.replace(/\s/g, '').replace(',', '.');
  if (clean === '' || Number.isNaN(Number(clean))) return null;
  return Math.round(Number(clean) * 100);
}

export function money(c: number): string {
  const sign = c < 0 ? '-' : '';
  const abs = Math.abs(c);
  const whole = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${sign}${whole},${String(abs % 100).padStart(2, '0')}`;
}

export const sign = (currency: string) => (currency === 'EUR' ? '€' : currency);

export function problemsOf(e: Expense): readonly Problem[] {
  if (e.status === 'scanning') return [];
  const out: Problem[] = [];
  for (const f of REQUIRED) {
    if (e.values[f].trim() !== '') continue;
    const note = e.notes.find((n) => n.field === f && n.whenEmpty === true);
    out.push({ id: `empty:${f}`, field: f, severity: 'error', text: note?.text ?? 'Не се чете в документа. Попълни го от снимката.', fields: [f] });
  }
  const sums = fieldsOf(e, ['base0', 'vat0', 'base1', 'vat1']);
  const total = cents(e.values.total);
  const parts = sums.map((f) => cents(e.values[f]));
  if (total !== null && parts.every((p) => p !== null)) {
    const sum = parts.reduce<number>((a, p) => a + (p ?? 0), 0);
    if (sum !== total) {
      out.push({
        id: 'sum',
        field: 'total',
        severity: 'error',
        text: `Основите и ДДС дават ${money(sum)} ${sign(e.values.currency)}, а общо в документа е ${money(total)} ${sign(e.values.currency)}. Провери сумите по ставка.`,
        fields: [...sums, 'total'],
      });
    }
  }
  for (const n of e.notes) {
    if (n.whenEmpty === true) continue;
    // A field the person changed is checked: its note is gone. A warning also goes with „Вярно е“.
    if (n.field !== null && e.values[n.field] !== e.scanned[n.field]) continue;
    if (n.severity === 'warning' && e.acked.includes(n.id)) continue;
    out.push({ id: n.id, field: n.field, severity: n.severity, text: n.text, fields: n.field === null ? [] : [n.field], ...(n.options === undefined ? {} : { options: n.options }), ...(n.field === null && n.severity === 'error' ? { rejectOnly: true } : {}) });
  }
  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'error' ? -1 : 1));
}

export function countsOf(e: Expense): { readonly errors: number; readonly warnings: number } {
  const all = problemsOf(e);
  return { errors: all.filter((p) => p.severity === 'error').length, warnings: all.filter((p) => p.severity === 'warning').length };
}

export function countsText(e: Expense): string {
  const { errors, warnings } = countsOf(e);
  const parts = [];
  if (errors > 0) parts.push(errors === 1 ? '1 грешка' : `${errors} грешки`);
  if (warnings > 0) parts.push(warnings === 1 ? '1 предупреждение' : `${warnings} предупреждения`);
  return parts.join(' · ');
}

// --- The documents ---------------------------------------------------------------------------------------------------

const US = { name: 'Фирма А ЕООД', eik: '204567893', vat: 'BG204567893' };
const EMPTY: Values = {
  supplierName: '',
  supplierEik: '',
  supplierVat: '',
  supplierCountry: 'България',
  kind: 'Фактура',
  number: '',
  issuedOn: '',
  taxEventOn: '',
  receivedOn: '17.12.2026',
  description: '',
  currency: 'EUR',
  base0: '',
  vat0: '',
  base1: '',
  vat1: '',
  total: '',
};

interface Template {
  readonly file: Expense['file'];
  readonly rates: readonly string[];
  readonly truth: Partial<Values>;
  /** What the scan read differently from the document. */
  readonly misread?: Partial<Values>;
  readonly printed: Omit<Printed, 'recipient'> & { readonly recipient?: Printed['recipient'] };
  readonly notes?: readonly ScanNote[];
  readonly supplierCheck: string;
  readonly fxLine?: string;
}

const TEMPLATES = {
  restaurant: {
    file: { name: 'IMG_4812.jpg', kind: 'photo' },
    rates: ['20 %'],
    truth: { supplierName: 'Под липите ЕООД', supplierEik: '203918476', supplierVat: 'BG203918476', number: '0000004812', issuedOn: '15.12.2026', taxEventOn: '15.12.2026', description: 'Ресторант', base0: '72,00', vat0: '14,40', total: '86,40' },
    misread: { number: '0000004872' },
    printed: {
      lang: 'bg',
      address: 'гр. София, ул. „Цар Асен“ 12',
      items: [
        { name: 'Обедно меню', qty: '4', sum: '56,00' },
        { name: 'Минерална вода 0,75 л', qty: '2', sum: '7,00' },
        { name: 'Кафе еспресо', qty: '4', sum: '9,00' },
      ],
      footer: 'Плащане: с карта. Благодарим Ви!',
      smudge: { field: 'number', hard: false },
    },
    notes: [{ id: 'n-number', field: 'number', severity: 'warning', text: 'Една цифра е размазана на снимката: 0000004872 или 0000004812.', options: ['0000004872', '0000004812'] }],
    supplierCheck: 'Намерен във VIES. Вече е контрагент на фирмата.',
  },
  hotel: {
    file: { name: 'Hotel-Rila-2291.pdf', kind: 'pdf' },
    rates: ['9 %', '20 %'],
    truth: { supplierName: 'Хотел Рила АД', supplierEik: '121456789', supplierVat: 'BG121456789', number: '0000022910', issuedOn: '11.12.2026', taxEventOn: '11.12.2026', description: 'Хотел', base0: '180,00', vat0: '16,20', base1: '35,00', vat1: '7,00', total: '238,20' },
    misread: { vat1: '1,00' },
    printed: {
      lang: 'bg',
      address: 'гр. Банско, ул. „Пирин“ 96',
      items: [
        { name: 'Нощувка, двойна стая (9 %)', qty: '2', sum: '180,00' },
        { name: 'Паркинг (20 %)', qty: '2', sum: '20,00' },
        { name: 'Минибар (20 %)', qty: '1', sum: '15,00' },
      ],
      footer: 'Плащане: по банков път.',
    },
    notes: [{ id: 'n-vat1', field: 'vat1', severity: 'warning', text: 'ДДС 1,00 не е 20 % от основата 35,00. В документа може да е 7,00.', options: ['1,00', '7,00'] }],
    supplierCheck: 'Намерен във VIES. Нов контрагент: добавя се при потвърждението.',
  },
  cloud: {
    file: { name: 'Cloudbase-INV-2026-1187.pdf', kind: 'pdf' },
    rates: ['Обратно начисляване'],
    truth: { supplierName: 'Cloudbase Inc.', supplierCountry: 'САЩ', number: 'INV-2026-1187', issuedOn: '01.12.2026', taxEventOn: '01.12.2026', description: 'Хостинг', currency: 'USD', base0: '240,00', vat0: '0,00', total: '240,00' },
    printed: {
      lang: 'en',
      address: '548 Market St, San Francisco, CA 94104, USA',
      items: [
        { name: 'Cloud hosting, Team plan, December 2026', qty: '1', sum: '200.00' },
        { name: 'Additional storage 500 GB', qty: '1', sum: '40.00' },
      ],
      footer: 'Paid by card ending 4417. No VAT charged.',
    },
    notes: [
      { id: 'n-vatno', field: 'supplierVat', severity: 'warning', text: 'Доставчик извън ЕС без ДДС номер в документа. Провери дали наистина няма.' },
      { id: 'n-rc', field: 'base0', severity: 'warning', text: 'Услуга от чужд доставчик: попълнено е „обратно начисляване“. За този разход ще трябва протокол по чл. 117 ЗДДС.' },
    ],
    supplierCheck: 'Извън ЕС: няма проверка във VIES. Нов контрагент.',
    fxLine: '240,00 USD = 221,36 € по курса на ЕЦБ за 01.12.2026 (1,0842)',
  },
  fuel: {
    file: { name: 'IMG_4830.jpg', kind: 'photo' },
    rates: ['20 %'],
    truth: { supplierName: 'Петрол Трейд ООД', supplierEik: '131245678', supplierVat: 'BG131245678', number: '1000345671', issuedOn: '16.12.2026', taxEventOn: '16.12.2026', description: 'Гориво', base0: '51,00', vat0: '10,20', total: '61,20' },
    misread: { number: '', supplierEik: '131245673' },
    printed: {
      lang: 'bg',
      address: 'гр. Пловдив, бул. „Марица“ 154',
      items: [{ name: 'Дизел, 40,8 л', qty: '1', sum: '51,00' }],
      footer: 'Плащане: с карта.',
      smudge: { field: 'number', hard: true },
    },
    notes: [
      { id: 'n-nonumber', field: 'number', severity: 'error', whenEmpty: true, text: 'Номерът не се чете: снимката е смачкана точно там. Попълни го от документа.' },
      { id: 'n-eik', field: 'supplierEik', severity: 'warning', text: 'ЕИК 131245673 не е намерен в Търговския регистър. Провери последната цифра.' },
    ],
    supplierCheck: 'Няма такъв ЕИК в Търговския регистър.',
  },
  other: {
    file: { name: 'IMG_4799.jpg', kind: 'photo' },
    rates: ['20 %'],
    truth: { supplierName: 'Офис Маркет ООД', supplierEik: '175432109', supplierVat: 'BG175432109', number: '0000910034', issuedOn: '09.12.2026', taxEventOn: '09.12.2026', description: 'Канцеларски материали', base0: '40,00', vat0: '8,00', total: '48,00' },
    printed: {
      lang: 'bg',
      address: 'гр. София, бул. „България“ 81',
      recipient: { name: 'Дими Консулт ЕООД', eik: '205512340', vat: 'BG205512340' },
      items: [
        { name: 'Хартия A4, 5 пакета', qty: '2', sum: '24,00' },
        { name: 'Тонер касета', qty: '1', sum: '16,00' },
      ],
      footer: 'Плащане: в брой.',
    },
    notes: [{ id: 'n-recipient', field: null, severity: 'error', text: 'Получателят в документа е „Дими Консулт ЕООД“ (ЕИК 205512340), а не тази фирма. Разходът не може да се потвърди тук.' }],
    supplierCheck: 'Намерен във VIES. Нов контрагент.',
  },
  telecom: {
    file: { name: 'Vivatel-12-2026.pdf', kind: 'pdf' },
    rates: ['20 %'],
    truth: { supplierName: 'Вивател ЕАД', supplierEik: '130460283', supplierVat: 'BG130460283', number: '7004518822', issuedOn: '14.12.2026', taxEventOn: '30.11.2026', description: 'Телефон и интернет', base0: '29,00', vat0: '5,80', total: '34,80' },
    printed: {
      lang: 'bg',
      address: 'гр. София, бул. „Цариградско шосе“ 115',
      items: [
        { name: 'Месечна такса, ноември 2026', qty: '1', sum: '25,00' },
        { name: 'Разговори извън пакета', qty: '1', sum: '4,00' },
      ],
      footer: 'Срок за плащане: 28.12.2026.',
    },
    supplierCheck: 'Намерен във VIES. Вече е контрагент на фирмата.',
  },
  taxi: {
    file: { name: 'IMG_4841.jpg', kind: 'photo' },
    rates: ['20 %'],
    truth: { supplierName: 'Жълти таксита ООД', supplierEik: '200718346', supplierVat: 'BG200718346', number: '0000067120', issuedOn: '17.12.2026', taxEventOn: '17.12.2026', description: 'Такси', base0: '15,00', vat0: '3,00', total: '18,00' },
    misread: { issuedOn: '17.12.2028' },
    printed: {
      lang: 'bg',
      address: 'гр. София, ул. „Опълченска“ 44',
      items: [{ name: 'Превоз, 11,2 км', qty: '1', sum: '15,00' }],
      footer: 'Плащане: в брой.',
    },
    notes: [{ id: 'n-future', field: 'issuedOn', severity: 'error', text: 'Датата 17.12.2028 е в бъдещето. Провери годината.', options: ['17.12.2028', '17.12.2026'] }],
    supplierCheck: 'Намерен във VIES. Нов контрагент.',
  },
} satisfies Record<string, Template>;

type TemplateKey = keyof typeof TEMPLATES;

function make(id: string, key: TemplateKey, status: Status, uploaded: string, rejectReason?: string): Expense {
  const tpl: Template = TEMPLATES[key];
  const truth = { ...EMPTY, ...tpl.truth };
  const scanned = { ...truth, ...tpl.misread };
  // A confirmed expense holds what a person has already checked.
  const values = status === 'confirmed' ? truth : scanned;
  return {
    id,
    file: tpl.file,
    status,
    uploaded,
    rates: tpl.rates,
    truth,
    printed: { ...tpl.printed, recipient: tpl.printed.recipient ?? US },
    scanned: status === 'confirmed' ? truth : scanned,
    values,
    notes: status === 'confirmed' ? [] : (tpl.notes ?? []),
    supplierCheck: tpl.supplierCheck,
    ...(tpl.fxLine === undefined ? {} : { fxLine: tpl.fxLine }),
    acked: [],
    ...(rejectReason === undefined ? {} : { rejectReason }),
  };
}

function first(): readonly Expense[] {
  return [
    make('e-fuel', 'fuel', 'scanning', 'преди малко'),
    make('e-rest', 'restaurant', 'awaiting', 'днес, 13:05'),
    make('e-hotel', 'hotel', 'awaiting', 'днес, 09:40'),
    make('e-cloud', 'cloud', 'awaiting', 'вчера'),
    make('e-other', 'other', 'awaiting', 'вчера'),
    make('e-c-taxi', 'taxi', 'confirmed', '17.12.2026'),
    make('e-c-fuel', 'fuel', 'confirmed', '16.12.2026'),
    make('e-telecom', 'telecom', 'confirmed', '14.12.2026'),
  ];
}

// What the next uploads bring, in turn.
const UPLOADS: readonly TemplateKey[] = ['taxi', 'telecom', 'restaurant', 'fuel'];
export const SCAN_MS = 4500;

let expenses = first();
let uploads = 0;
const listeners = new Set<() => void>();

function set(next: readonly Expense[]): void {
  expenses = next;
  for (const l of listeners) l();
}

function patch(id: string, change: (e: Expense) => Expense): void {
  set(expenses.map((e) => (e.id === id ? change(e) : e)));
}

function finishScan(id: string): void {
  window.setTimeout(() => patch(id, (e) => (e.status === 'scanning' ? { ...e, status: 'awaiting' } : e)), SCAN_MS);
}

let started = false;

export const actions = {
  /** Uploads a file (or takes a photo): a new expense that the scan fills after a few seconds. Returns its id. */
  upload(kind?: 'photo' | 'pdf'): string {
    const pool = kind === undefined ? UPLOADS : UPLOADS.filter((k) => TEMPLATES[k].file.kind === kind);
    const key = pool[uploads % pool.length] ?? 'taxi';
    uploads += 1;
    const id = `e-up-${uploads}`;
    set([make(id, key, 'scanning', 'преди малко'), ...expenses]);
    finishScan(id);
    return id;
  },
  setValue(id: string, field: FieldId, value: string): void {
    patch(id, (e) => ({ ...e, values: { ...e.values, [field]: value } }));
  },
  ack(id: string, noteId: string): void {
    patch(id, (e) => ({ ...e, acked: [...e.acked, noteId] }));
  },
  confirm(id: string): void {
    patch(id, (e) => ({ ...e, status: 'confirmed' }));
  },
  reject(id: string, reason: string): void {
    patch(id, (e) => ({ ...e, status: 'rejected', rejectReason: reason }));
  },
  /** Back to „Чака потвърждение“: a rejected expense returns, a confirmed one is corrected. */
  reopen(id: string): void {
    patch(id, (e) => ({ ...e, status: 'awaiting' }));
  },
  rescan(id: string): void {
    patch(id, (e) => ({ ...e, status: 'scanning', values: e.scanned, acked: [] }));
    finishScan(id);
  },
};

export function useExpenses(): readonly Expense[] {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      // The expense that is being scanned when the prototype opens.
      if (!started) {
        started = true;
        for (const e of expenses) if (e.status === 'scanning') finishScan(e.id);
      }
      return () => listeners.delete(l);
    },
    () => expenses,
  );
}

export const STATUS_NAME: Record<Status, string> = { scanning: 'Сканира се', awaiting: 'Чака потвърждение', confirmed: 'Потвърден', rejected: 'Отхвърлен' };

/** The expenses a person still has to check, the oldest upload first. */
export function awaitingOf(all: readonly Expense[]): readonly Expense[] {
  return all.filter((e) => e.status === 'awaiting');
}
