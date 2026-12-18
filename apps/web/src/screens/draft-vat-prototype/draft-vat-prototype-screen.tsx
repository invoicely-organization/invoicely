/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway: one draft of a sales invoice for two tickets together, „Черновата показва своята фирма накратко
// и банковата сметка, която може да се смени“ and „Продажба без ДДС с основание: пълният списък по ЗДДС и свободен текст“,
// by Yoan's decisions of 18.12.2026: the companies on top as in variant B, the VAT under „Данъчна основа“ with two
// ticks („Начислява се ДДС“, „ДДС на всеки ред“, only 20 % or 0 %), the basis from the list of variant D, the payment
// last („По банка“ / „В брой“). Fake data, no api.
// ?v=20 %|без ДДС|по редове: the VAT state to start from; ?co=reg|noAccount|notReg: the own company; ?cp=bg|eu|nonEu|person.
import { useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { CheckIcon, PencilLine, Plus, SearchIcon, Trash2, TriangleAlertIcon, XIcon } from 'lucide-react';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { Checkbox } from '../../components/checkbox';
import { DecimalInput } from '../../components/decimal-input';
import { FormField } from '../../components/form-field';
import { IconButton } from '../../components/icon-button';
import { Input } from '../../components/input';
import { PrototypeSwitcher } from '../../components/prototype-switcher';
import { Segmented } from '../../components/segmented';
import { Textarea } from '../../components/textarea';

type Counterparty = 'bg' | 'eu' | 'nonEu' | 'person';
type CompanyState = 'reg' | 'noAccount' | 'notReg';
type Payment = 'bank' | 'cash';
type Rate = '20' | '0';
// The kind sets the cell of the declaration; a free basis picks it first (docs/research/prodazhba-bez-dds.md).
type Kind = 'zero' | 'abroad' | 'exempt' | 'reverse';

interface Treatment {
  readonly id: string;
  readonly kind: Kind;
  readonly label: string;
  readonly basis: string;
  readonly only?: readonly Counterparty[];
}

const KIND_NAMES: Record<Kind, string> = {
  zero: '0 %: износ, транспорт, международни',
  abroad: 'Място на изпълнение в чужбина',
  exempt: 'Освободени доставки',
  reverse: 'Обратно начисляване: ДДС-то дължи получателят',
};

const KIND_SHORT: Record<Kind, { readonly name: string; readonly hint: string }> = {
  zero: { name: '0 %', hint: 'нулева ставка по глава трета ЗДДС' },
  exempt: { name: 'Освободена', hint: 'освободена доставка по глава четвърта ЗДДС' },
  abroad: { name: 'В чужбина', hint: 'място на изпълнение извън страната, чл. 69, ал. 2 ЗДДС' },
  reverse: { name: 'Обратно', hint: 'обратно начисляване в страната, чл. 163а ЗДДС' },
};

const TREATMENTS: readonly Treatment[] = [
  { id: 'icd', kind: 'zero', label: 'Вътреобщностна доставка на стоки', basis: 'чл. 53, ал. 1 във вр. с чл. 7 ЗДДС', only: ['eu'] },
  { id: 'export', kind: 'zero', label: 'Износ на стоки извън ЕС', basis: 'чл. 28 ЗДДС' },
  { id: 'pass', kind: 'zero', label: 'Международен превоз на пътници', basis: 'чл. 29 ЗДДС' },
  { id: 'goods', kind: 'zero', label: 'Международен превоз на стоки, спедиция, куриер', basis: 'чл. 30 ЗДДС' },
  { id: 'ships', kind: 'zero', label: 'Кораби и самолети в международни рейсове', basis: 'чл. 31 ЗДДС' },
  { id: 'noneu', kind: 'zero', label: 'Необщностни стоки и услугите по тях', basis: 'чл. 32 ЗДДС' },
  { id: 'work', kind: 'zero', label: 'Работа по стоки, които напускат ЕС', basis: 'чл. 33 ЗДДС', only: ['eu', 'nonEu'] },
  { id: 'agent', kind: 'zero', label: 'Посредник по доставка с 0 %', basis: 'чл. 36 ЗДДС' },
  { id: 'import', kind: 'zero', label: 'Услуги, свързани с внос', basis: 'чл. 36а ЗДДС' },
  { id: 'eusvc', kind: 'abroad', label: 'Услуга за фирма от ЕС', basis: 'чл. 21, ал. 2 ЗДДС, обратно начисляване', only: ['eu'] },
  { id: 'nonsvc', kind: 'abroad', label: 'Услуга за клиент извън ЕС', basis: 'чл. 21, ал. 2 ЗДДС', only: ['nonEu'] },
  { id: 'health', kind: 'exempt', label: 'Здравни услуги', basis: 'чл. 39 ЗДДС' },
  { id: 'social', kind: 'exempt', label: 'Социални услуги и осигуряване', basis: 'чл. 40 ЗДДС' },
  { id: 'edu', kind: 'exempt', label: 'Образование, частни уроци, спорт', basis: 'чл. 41 ЗДДС' },
  { id: 'culture', kind: 'exempt', label: 'Култура: билети за театър, музей, концерт', basis: 'чл. 42 ЗДДС' },
  { id: 'npo', kind: 'exempt', label: 'Нестопанска организация', basis: 'чл. 44 ЗДДС' },
  { id: 'land', kind: 'exempt', label: 'Земя: продажба, наем, аренда', basis: 'чл. 45, ал. 1 ЗДДС' },
  { id: 'old', kind: 'exempt', label: 'Сграда, която не е нова', basis: 'чл. 45, ал. 3 ЗДДС' },
  { id: 'home', kind: 'exempt', label: 'Наем на жилище на физическо лице', basis: 'чл. 45, ал. 4 ЗДДС', only: ['person'] },
  { id: 'credit', kind: 'exempt', label: 'Кредит, лихва, лизинг', basis: 'чл. 46, ал. 1, т. 1 ЗДДС' },
  { id: 'pay', kind: 'exempt', label: 'Плащания, сметки, валута, ценни книжа', basis: 'чл. 46, ал. 1 ЗДДС' },
  { id: 'ins', kind: 'exempt', label: 'Застраховане', basis: 'чл. 47 ЗДДС' },
  { id: 'gamble', kind: 'exempt', label: 'Хазарт', basis: 'чл. 48 ЗДДС' },
  { id: 'post', kind: 'exempt', label: 'Пощенски марки и универсална пощенска услуга', basis: 'чл. 49 ЗДДС' },
  { id: 'nocredit', kind: 'exempt', label: 'Стока, по която не е ползван данъчен кредит', basis: 'чл. 50, ал. 1 ЗДДС' },
  { id: 'waste', kind: 'reverse', label: 'Отпадъци и услуги по тях', basis: 'обратно начисляване по чл. 163а, ал. 2 ЗДДС', only: ['bg'] },
  { id: 'grain', kind: 'reverse', label: 'Зърно и маслодайни култури', basis: 'обратно начисляване по чл. 163а, ал. 2 ЗДДС', only: ['bg'] },
];

// The basis of the document: a case of the list, or a free text with the kind the person picked; none until chosen.
type Basis = { readonly type: 'case'; readonly id: string } | { readonly type: 'free'; readonly kind: Kind; readonly text: string } | null;

const PRESETS = [
  { key: '20 %', name: 'с ДДС 20 % на всички редове' },
  { key: 'без ДДС', name: 'без ДДС, с основание' },
  { key: 'по редове', name: 'ДДС на всеки ред: 20 % и 0 %' },
] as const;

const COMPANIES: readonly { readonly key: CompanyState; readonly name: string }[] = [
  { key: 'reg', name: 'рег. по ДДС, със сметки' },
  { key: 'noAccount', name: 'без банкова сметка' },
  { key: 'notReg', name: 'не е рег. по ДДС' },
];

const COUNTERPARTIES: readonly {
  readonly key: Counterparty;
  readonly name: string;
  readonly title: string;
  readonly address: string;
  readonly numbers: string;
}[] = [
  { key: 'bg', name: 'БГ фирма', title: 'ДСВ Технолоджис ЕООД', address: 'ул. Марагидик 19, ет. 2, офис 1, 8000 Бургас', numbers: 'ЕИК 206510866 · ДДС BG206510866' },
  { key: 'eu', name: 'от ЕС', title: 'Nordwind Logistik GmbH', address: 'Speicherstadt 7, 20457 Hamburg, Германия', numbers: 'ДДС DE811234567' },
  { key: 'nonEu', name: 'извън ЕС', title: 'Acme Corp.', address: '500 Market St, San Francisco, САЩ', numbers: 'без ДДС номер' },
  { key: 'person', name: 'физ. лице', title: 'Иван Георгиев', address: 'ул. Шипка 4, 1000 София', numbers: 'физическо лице' },
];

interface BankAccount {
  readonly id: string;
  readonly bankName: string;
  readonly iban: string;
  readonly currency: string;
}

const ACCOUNTS: readonly BankAccount[] = [
  { id: 'a-eur', bankName: 'Банка ДСК', iban: 'BG80STSA93000012345678', currency: 'EUR' },
  { id: 'a-usd', bankName: 'УниКредит Булбанк', iban: 'BG18UNCR70001523456789', currency: 'USD' },
];

interface Line {
  readonly id: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: string | null;
  readonly price: string | null;
  readonly rate: Rate;
}

const LINES: readonly Line[] = [
  { id: 'l1', name: 'Frontend Developer', unit: 'ден', quantity: '23', price: '290', rate: '20' },
  { id: 'l2', name: 'Хостинг за декември', unit: 'бр.', quantity: '1', price: '120', rate: '20' },
];

function money(n: number): string {
  return `${n.toLocaleString('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

function amount(line: Line): number {
  const n = (s: string | null): number => Number((s ?? '0').replace(',', '.')) || 0;
  return Math.round(n(line.quantity) * n(line.price) * 100) / 100;
}

function treatmentOf(id: string): Treatment | undefined {
  return TREATMENTS.find((t) => t.id === id);
}

function basisText(basis: Basis): string | null {
  if (basis === null) return null;
  if (basis.type === 'free') return basis.text.trim() === '' ? null : basis.text.trim();
  return treatmentOf(basis.id)?.basis ?? null;
}

function groupedIban(iban: string): string {
  return iban.replace(/(.{4})/g, '$1 ').trim();
}

function FixLink({ children }: { readonly children: string }) {
  return (
    <a href="#" className="font-medium text-foreground underline decoration-border decoration-2 underline-offset-4" onClick={(e) => e.preventDefault()}>
      {children}
    </a>
  );
}

// „От“ / „До“, side by side where the panel is wide, one under the other on a phone (variant B).
function Parties({ cp, company }: { readonly cp: Counterparty; readonly company: CompanyState }) {
  const c = COUNTERPARTIES.find((x) => x.key === cp) ?? COUNTERPARTIES[0];
  return (
    <div className="@container">
      <div className="grid grid-cols-1 gap-2 *:min-w-0 @lg:grid-cols-2">
        <div className="rounded-xl border p-3 text-sm">
          <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">От</p>
          <p className="font-semibold wrap-break-word">Фючър Екс ЕООД</p>
          <p className="text-muted-foreground wrap-break-word">ул. Брезите 12, 7000 Русе</p>
          <p className="text-muted-foreground wrap-break-word">{company === 'notReg' ? 'ЕИК 208324668 · не е регистрирана по ДДС' : 'ЕИК 208324668 · ДДС BG208324668'}</p>
        </div>
        <button
          type="button"
          className="flex w-full items-start justify-between gap-3 rounded-xl bg-secondary p-3 text-left text-sm outline-none hover:bg-chip focus-visible:ring-2 focus-visible:ring-ring"
        >
          <span className="min-w-0">
            <span className="block text-xs font-semibold tracking-label text-muted-foreground uppercase">До</span>
            <span className="block font-semibold wrap-break-word">{c?.title}</span>
            <span className="block text-muted-foreground wrap-break-word">{c?.address}</span>
            <span className="block text-muted-foreground wrap-break-word">{c?.numbers}</span>
          </span>
          <span className="shrink-0 font-medium underline decoration-border decoration-2 underline-offset-4">Промени</span>
        </button>
      </div>
    </div>
  );
}

// A line: the name, then quantity, unit and price; with „ДДС на всеки ред“ a small 20 % / 0 % beside the amount. On a
// wide panel all of it is one row; on a phone the VAT and the amount go under the price.
function LineRow({ line, index, perLine, onChange }: { readonly line: Line; readonly index: number; readonly perLine: boolean; readonly onChange: (l: Line) => void }) {
  return (
    <div className="@container flex flex-col gap-2 border-b pb-3 last:border-b-0">
      <div className="flex items-end gap-1">
        <div className="min-w-0 flex-1">
          <FormField name={`lines.${index}.description`} label="Продукт или услуга">
            <Input value={line.name} readOnly />
          </FormField>
        </div>
        <IconButton label={`Махни ред ${index + 1}`} icon={Trash2} onClick={() => undefined} />
      </div>
      <div className="grid grid-cols-12 items-end gap-2 *:min-w-0">
        <div className="col-span-3 @xl:col-span-2">
          <FormField name={`lines.${index}.quantity`} label="К-во">
            <DecimalInput value={line.quantity} onChange={(v) => onChange({ ...line, quantity: v })} />
          </FormField>
        </div>
        <div className="col-span-4 @xl:col-span-2">
          <FormField name={`lines.${index}.unit`} label="Мярка">
            <Input value={line.unit} readOnly />
          </FormField>
        </div>
        <div className="col-span-5 @xl:col-span-3">
          <FormField name={`lines.${index}.unitPrice`} label="Цена без ДДС">
            <DecimalInput value={line.price} onChange={(v) => onChange({ ...line, price: v })} />
          </FormField>
        </div>
        <div className="col-span-12 flex items-end justify-between gap-3 @xl:col-span-5">
          {perLine ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium">ДДС</span>
              <Segmented
                label={`ДДС на ред ${index + 1}`}
                options={[
                  { value: '20', label: '20 %' },
                  { value: '0', label: '0 %' },
                ]}
                value={line.rate}
                onValueChange={(rate) => onChange({ ...line, rate })}
              />
            </div>
          ) : (
            <span />
          )}
          <p className="flex h-10 shrink-0 items-center font-semibold whitespace-nowrap tabular-nums">{money(amount(line))}</p>
        </div>
      </div>
    </div>
  );
}

function CaseRow({ t, chosen, onPick }: { readonly t: Treatment; readonly chosen: boolean; readonly onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} className={`flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left hover:bg-secondary ${chosen ? 'bg-secondary' : ''}`}>
      <CheckIcon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${chosen ? '' : 'invisible'}`} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium wrap-break-word">{t.label}</span>
        <span className="block text-xs text-muted-foreground wrap-break-word">{t.basis}</span>
      </span>
    </button>
  );
}

// The free basis: first the kind (it decides the cell of the declaration), then the text that goes on the invoice.
function FreeBasis({ value, onChange }: { readonly value: Extract<Basis, { type: 'free' }>; readonly onChange: (b: Basis) => void }) {
  const kinds = Object.keys(KIND_SHORT) as Kind[];
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-3">
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium">Какъв е случаят?</p>
        <p className="text-xs text-muted-foreground">От него зависи в коя клетка на справката-декларация отива сделката.</p>
        <div className="flex flex-wrap gap-1.5">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => onChange({ ...value, kind: k })}
              className={`rounded-full border px-3 py-1 text-sm ${value.kind === k ? 'border-foreground bg-foreground text-background' : 'hover:bg-secondary'}`}
            >
              {KIND_SHORT[k].name}
            </button>
          ))}
        </div>
        <p className="text-xs text-muted-foreground wrap-break-word">{KIND_SHORT[value.kind].hint}</p>
      </div>
      <FormField name="freeBasis" label="Основание за неначисляване на ДДС" hint="Пише се на фактурата така, както е тук. Например: „чл. 41, т. 2 ЗДДС“.">
        <Textarea rows={2} value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })} placeholder="чл. … ЗДДС" />
      </FormField>
    </div>
  );
}

// „Основание за неначисляване на ДДС“: what is chosen, with „Смени“; it opens the list of variant D, grouped by kind,
// with a search, and „Друго основание…“ at the end. Only the cases this counterparty may carry.
function BasisPicker({ cp, basis, onChange }: { readonly cp: Counterparty; readonly basis: Basis; readonly onChange: (b: Basis) => void }) {
  const [open, setOpen] = useState(basis === null);
  const [q, setQ] = useState('');
  const s = q.trim().toLowerCase();
  const list = TREATMENTS.filter((t) => (t.only === undefined || t.only.includes(cp)) && (s === '' || `${t.label} ${t.basis} ${KIND_NAMES[t.kind]}`.toLowerCase().includes(s)));
  const groups = (Object.keys(KIND_NAMES) as Kind[]).map((kind) => ({ kind, items: list.filter((t) => t.kind === kind) })).filter((g) => g.items.length > 0);
  const pick = (b: Basis): void => {
    onChange(b);
    setOpen(false);
    setQ('');
  };
  const chosen = basis?.type === 'case' ? treatmentOf(basis.id) : undefined;
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">Основание за неначисляване на ДДС</p>
      {basis !== null && !open && (
        <div className="flex items-start justify-between gap-2 rounded-xl border bg-card p-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium wrap-break-word">{basis.type === 'free' ? `Друго основание · ${KIND_SHORT[basis.kind].name}` : (chosen?.label ?? '')}</p>
            <p className="text-xs text-muted-foreground wrap-break-word">{basisText(basis) ?? 'Напиши основанието.'}</p>
          </div>
          <Button type="button" size="sm" variant="ghost" className="shrink-0" onClick={() => setOpen(true)}>
            Смени
          </Button>
        </div>
      )}
      {open && (
        <div className="flex flex-col gap-1 rounded-2xl border bg-popover p-2 shadow-sm">
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <SearchIcon aria-hidden="true" className="absolute top-3 left-3 size-4 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Търси: застраховка, наем, чл. 46…" className="pl-9" />
            </div>
            {basis !== null && (
              <button type="button" aria-label="Затвори списъка" className="rounded-full p-2 hover:bg-secondary" onClick={() => setOpen(false)}>
                <XIcon aria-hidden="true" className="size-4" />
              </button>
            )}
          </div>
          <div className="max-h-[45dvh] min-h-0 overflow-y-auto">
            {groups.map((g) => (
              <div key={g.kind} className="pt-2">
                <p className="px-2 pb-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">{KIND_NAMES[g.kind]}</p>
                {g.items.map((t) => (
                  <CaseRow key={t.id} t={t} chosen={basis?.type === 'case' && basis.id === t.id} onPick={() => pick({ type: 'case', id: t.id })} />
                ))}
              </div>
            ))}
            {list.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{`Няма случай „${q}“. Напиши основанието свободно отдолу.`}</p>}
            <button
              type="button"
              onClick={() => pick({ type: 'free', kind: 'exempt', text: q.trim() })}
              className="mt-2 flex w-full items-center gap-2 rounded-xl border-t px-2 py-3 text-left text-sm font-medium hover:bg-secondary"
            >
              <PencilLine aria-hidden="true" className="size-4 shrink-0" />
              <span className="min-w-0 wrap-break-word">{q.trim() === '' ? 'Друго основание…' : `Друго основание: „${q.trim()}“`}</span>
            </button>
          </div>
        </div>
      )}
      {basis?.type === 'free' && !open && <FreeBasis value={basis} onChange={onChange} />}
    </div>
  );
}

function Row({ label, value, strong = false }: { readonly label: string; readonly value: string; readonly strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-3 ${strong ? 'border-t pt-2 text-base font-semibold' : ''}`}>
      <dt className={`min-w-0 wrap-break-word ${strong ? '' : 'text-muted-foreground'}`}>{label}</dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
}

interface VatState {
  readonly charge: boolean;
  readonly perLine: boolean;
  readonly basis: Basis;
}

// The sums with the VAT under „Данъчна основа“: the two ticks, then „ДДС 20 %“ and its amount, or VAT 0 and the basis.
// A company that is not registered has no choice: no VAT, by ЗДДС чл. 113, ал. 9, and it is said why.
function Totals({
  lines,
  vat,
  setVat,
  cp,
  registered,
}: {
  readonly lines: readonly Line[];
  readonly vat: VatState;
  readonly setVat: (v: VatState) => void;
  readonly cp: Counterparty;
  readonly registered: boolean;
}) {
  const rateOf = (l: Line): number => (!registered || !vat.charge ? 0 : vat.perLine ? Number(l.rate) : 20);
  const base = lines.reduce((s, l) => s + amount(l), 0);
  const base20 = lines.filter((l) => rateOf(l) === 20).reduce((s, l) => s + amount(l), 0);
  const base0 = base - base20;
  const tax = Math.round(base20 * 20) / 100;
  const needsBasis = registered && base0 > 0;
  return (
    <div className="flex flex-col gap-3 rounded-xl bg-secondary p-3 text-sm">
      <dl className="flex flex-col gap-1">
        <Row label="Данъчна основа" value={money(base)} />
      </dl>
      <div className="flex flex-col gap-2 border-y py-3">
        <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">ДДС</p>
        {registered ? (
          <>
            <Checkbox label="Начислява се ДДС" checked={vat.charge} onChange={(e) => setVat({ ...vat, charge: e.target.checked })} className="text-sm" />
            <Checkbox
              label="ДДС на всеки ред"
              checked={vat.perLine && vat.charge}
              disabled={!vat.charge}
              onChange={(e) => setVat({ ...vat, perLine: e.target.checked })}
              className="text-sm"
            />
            <p className="text-xs text-muted-foreground">
              {!vat.charge
                ? 'Документът е без ДДС. Законът иска на фактурата да пише защо (ЗДДС чл. 114, ал. 1, т. 12): избери основанието.'
                : vat.perLine
                  ? 'Всеки ред има свое ДДС: 20 % или 0 %. Редовете с 0 % вземат основанието отдолу.'
                  : 'Всички редове са с 20 %. За различно ДДС по редове отметни „ДДС на всеки ред“.'}
            </p>
          </>
        ) : (
          <p className="text-xs text-muted-foreground">
            Фирмата не е регистрирана по ДДС, затова документът е без ДДС с основание чл. 113, ал. 9 ЗДДС. Когато се регистрира, попълни „ДДС регистрация от“ във{' '}
            <FixLink>„Фирмата → Данни“</FixLink>.
          </p>
        )}
        {needsBasis && <BasisPicker key={cp} cp={cp} basis={vat.basis} onChange={(basis) => setVat({ ...vat, basis })} />}
      </div>
      <dl className="flex flex-col gap-1">
        {registered && vat.charge && vat.perLine && base0 > 0 && (
          <>
            <Row label="Основа 20 %" value={money(base20)} />
            <Row label="Основа 0 %" value={money(base0)} />
          </>
        )}
        <Row label={registered && vat.charge ? 'ДДС 20 %' : 'ДДС'} value={money(tax)} />
        <Row label="За плащане" value={money(base + tax)} strong />
        {!registered && <p className="pt-1 text-xs text-muted-foreground">Основание за неначисляване на ДДС: чл. 113, ал. 9 ЗДДС</p>}
        {needsBasis && basisText(vat.basis) !== null && <p className="pt-1 text-xs text-muted-foreground wrap-break-word">{`Основание за неначисляване на ДДС: ${basisText(vat.basis) ?? ''}`}</p>}
      </dl>
    </div>
  );
}

// The last block: „По банка“ or „В брой“, and with the bank the account, which can be changed here.
function PaymentBlock({
  accounts,
  payment,
  setPayment,
  accountId,
  setAccountId,
  currency,
}: {
  readonly accounts: readonly BankAccount[];
  readonly payment: Payment;
  readonly setPayment: (p: Payment) => void;
  readonly accountId: string;
  readonly setAccountId: (id: string) => void;
  readonly currency: string;
}) {
  const account = accounts.find((a) => a.id === accountId) ?? accounts[0];
  return (
    <section aria-label="Плащане" className="flex flex-col gap-3 rounded-xl border p-3 text-sm">
      <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">Плащане</p>
      <div role="radiogroup" aria-label="Начин на плащане" className="flex flex-wrap gap-x-6 gap-y-2">
        {(
          [
            ['bank', 'По банка'],
            ['cash', 'В брой'],
          ] as const
        ).map(([value, label]) => (
          <label key={value} className="flex cursor-pointer items-center gap-2.5 text-base">
            <input type="radio" name="payment" className="size-4 accent-primary" checked={payment === value} onChange={() => setPayment(value)} />
            {label}
          </label>
        ))}
      </div>
      {payment === 'bank' &&
        (account === undefined ? (
          <p className="flex items-start gap-1.5 text-warning">
            <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="min-w-0 wrap-break-word">
              Фирмата няма банкова сметка, а документът е „По банка“: контрагентът няма да знае къде да плати. <FixLink>Добави сметка в „Банкови сметки“</FixLink> или избери
              „В брой“.
            </span>
          </p>
        ) : (
          <div role="radiogroup" aria-label="Банкова сметка" className="flex flex-col gap-2">
            {accounts.map((a) => {
              const chosen = a.id === account.id;
              return (
                <button
                  key={a.id}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  onClick={() => setAccountId(a.id)}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring ${chosen ? 'border-foreground bg-secondary' : 'hover:bg-secondary'}`}
                >
                  <span aria-hidden="true" className={`mt-1 size-3.5 shrink-0 rounded-full border-2 ${chosen ? 'border-foreground bg-foreground' : 'border-input'}`} />
                  <span className="min-w-0">
                    <span className="block font-semibold wrap-break-word">{`${a.bankName} · ${a.currency}`}</span>
                    <span className="block text-muted-foreground wrap-break-word tabular-nums">{groupedIban(a.iban)}</span>
                  </span>
                </button>
              );
            })}
            {account.currency !== currency && (
              <p className="text-muted-foreground">{`Сметката е в ${account.currency}, документът в ${currency}. Банката ще превалутира плащането.`}</p>
            )}
          </div>
        ))}
      {payment === 'cash' && <p className="text-muted-foreground">На фактурата пише „Начин на плащане: в брой“ и няма банкова сметка.</p>}
    </section>
  );
}

function presetOf(key: string): VatState {
  if (key === 'без ДДС') return { charge: false, perLine: false, basis: null };
  if (key === 'по редове') return { charge: true, perLine: true, basis: null };
  return { charge: true, perLine: false, basis: null };
}

function Panel({ preset, company, cp }: { readonly preset: string; readonly company: CompanyState; readonly cp: Counterparty }) {
  const registered = company !== 'notReg';
  const accounts = company === 'noAccount' ? [] : ACCOUNTS;
  const [lines, setLines] = useState<readonly Line[]>(preset === 'по редове' ? LINES.map((l) => (l.id === 'l2' ? { ...l, rate: '0' } : l)) : LINES);
  const [vat, setVat] = useState<VatState>(presetOf(preset));
  // „По банка“ with the account of the company when it has one; „В брой“ when it has none.
  const [payment, setPayment] = useState<Payment>(accounts.length > 0 ? 'bank' : 'cash');
  const [accountId, setAccountId] = useState(ACCOUNTS[0]?.id ?? '');
  const currency = 'EUR';
  const perLine = registered && vat.charge && vat.perLine;
  const anyZero = registered && (!vat.charge || (vat.perLine && lines.some((l) => l.rate === '0')));
  const left: string[] = [];
  if (anyZero && basisText(vat.basis) === null) left.push('Избери основанието за неначисляване на ДДС: законът иска то да пише на фактурата.');
  if (payment === 'bank' && accounts.length === 0) left.push('Плащане „По банка“ без банкова сметка: добави сметка или избери „В брой“.');

  return (
    <section aria-label="Документ" className="flex flex-col gap-4 rounded-3xl bg-card p-card">
      <div className="flex flex-col gap-1">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">
          Фактура <span className="rounded-full bg-secondary px-2 py-0.5">Чернова</span>
        </p>
        <h2 className="text-lg font-bold tabular-nums">0000000114</h2>
      </div>
      <Parties cp={cp} company={company} />
      <div className="flex flex-col gap-3">
        {lines.map((l, i) => (
          <LineRow key={l.id} line={l} index={i} perLine={perLine} onChange={(next) => setLines(lines.map((x) => (x.id === next.id ? next : x)))} />
        ))}
        <Button type="button" variant="outline" size="sm" className="self-start">
          <Plus aria-hidden="true" />
          Ред
        </Button>
      </div>
      <div className="rounded-xl bg-secondary p-3 text-sm text-muted-foreground wrap-break-word">Дата 18.12.2026 · данъчно събитие 18.12.2026 · падеж 01.01.2027 · EUR</div>
      <Totals lines={lines} vat={vat} setVat={setVat} cp={cp} registered={registered} />
      <PaymentBlock accounts={accounts} payment={payment} setPayment={setPayment} accountId={accountId} setAccountId={setAccountId} currency={currency} />
      {left.length > 0 && (
        <div className="text-sm text-warning">
          <p className="font-semibold">Остава:</p>
          <ul className="list-disc pl-5">
            {left.map((text) => (
              <li key={text} className="wrap-break-word">
                {text}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="flex items-center gap-2">
        <Button type="button" className="flex-1" disabled={left.length > 0}>
          Издай
        </Button>
        <Button type="button" variant="ghost">
          Изтрий
        </Button>
      </div>
    </section>
  );
}

export function DraftVatPrototypeScreen() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const preset = PRESETS.some((p) => p.key === search.v) ? (search.v as string) : '20 %';
  const company = COMPANIES.find((c) => c.key === search.co)?.key ?? 'reg';
  const cp = COUNTERPARTIES.find((c) => c.key === search.cp)?.key ?? 'bg';
  const go = (next: { v?: string; co?: string; cp?: string }): void =>
    void navigate({ to: '/prototype/chernova-dds', search: { v: preset, co: company, cp, ...next } as never });
  const chip = (on: boolean): string => `rounded-full px-2 py-1 ${on ? 'bg-white text-black' : 'hover:bg-white/15'}`;

  return (
    <div className="min-h-dvh bg-canvas px-3 py-6 pb-28 md:px-8">
      <div className="mx-auto flex max-w-[44rem] flex-col gap-4">
        <Alert>
          <AlertDescription>
            Прототип: данните са измислени, нищо не се записва. Стрелките долу сменят началното ДДС, бутоните — своята фирма и контрагента. Отметките и бутоните в черновата
            работят.
          </AlertDescription>
        </Alert>
        <Panel key={`${preset}-${company}-${cp}`} preset={preset} company={company} cp={cp} />
      </div>
      <PrototypeSwitcher variants={PRESETS} current={preset} onChange={(v) => go({ v })}>
        {COMPANIES.map((c) => (
          <button key={c.key} type="button" className={chip(c.key === company)} onClick={() => go({ co: c.key })}>
            {c.name}
          </button>
        ))}
        <span aria-hidden="true" className="px-1 text-white/40">
          |
        </span>
        {COUNTERPARTIES.map((c) => (
          <button key={c.key} type="button" className={chip(c.key === cp)} onClick={() => go({ cp: c.key })}>
            {c.name}
          </button>
        ))}
      </PrototypeSwitcher>
    </div>
  );
}
