/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway („Продажба без ДДС с основание: пълният списък по ЗДДС и свободен текст“).
// The line of a sales invoice draft with fake data and no api: three ways to choose the VAT of a line among every case
// of ЗДДС (docs/research/prodazhba-bez-dds.md), with a free-text basis, and how the basis shows on the line and in the
// totals. ?v=D|A|B|C picks the variant (D, the mix of A and C Yoan chose, by default), ?cp=bg|eu|nonEu|person the
// counterparty.
import { useMemo, useState } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { CheckIcon, ChevronDown, PencilLine, SearchIcon, XIcon } from 'lucide-react';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { DecimalInput } from '../../components/decimal-input';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/popover';
import { PrototypeSwitcher } from '../../components/prototype-switcher';
import { Segmented } from '../../components/segmented';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../components/sheet';
import { Textarea } from '../../components/textarea';

type Counterparty = 'bg' | 'eu' | 'nonEu' | 'person';
// The kind sets the cell of the declaration; a free basis picks it first.
type Kind = 'vat' | 'zero' | 'abroad' | 'exempt' | 'reverse';

interface Treatment {
  readonly id: string;
  readonly kind: Kind;
  readonly label: string;
  readonly basis: string | null;
  readonly rate: number;
  readonly cell: string;
  readonly only?: readonly Counterparty[];
  readonly common?: boolean;
}

const KIND_NAMES: Record<Kind, string> = {
  vat: 'Със ДДС',
  zero: '0 %: износ, транспорт, международни',
  abroad: 'Без ДДС: място на изпълнение в чужбина',
  exempt: 'Освободени доставки',
  reverse: 'Обратно начисляване: ДДС-то дължи получателят',
};

// The short name of a kind for the free basis and the totals.
const KIND_SHORT: Record<Exclude<Kind, 'vat'>, { readonly name: string; readonly hint: string; readonly cell: string }> = {
  zero: { name: '0 %', hint: 'нулева ставка по глава трета ЗДДС', cell: 'кл. 14' },
  exempt: { name: 'Освободена', hint: 'освободена доставка по глава четвърта ЗДДС', cell: 'кл. 19' },
  abroad: { name: 'В чужбина', hint: 'място на изпълнение извън страната, чл. 69, ал. 2', cell: 'кл. 18' },
  reverse: { name: 'Обратно', hint: 'обратно начисляване в страната, чл. 163а', cell: 'кл. 11 без данък' },
};

const TREATMENTS: readonly Treatment[] = [
  { id: 's20', kind: 'vat', label: '20 %', basis: null, rate: 20, cell: 'кл. 11', common: true },
  { id: 's9', kind: 'vat', label: '9 %: настаняване в хотел и др.', basis: null, rate: 9, cell: 'кл. 13' },
  { id: 'icd', kind: 'zero', label: 'Вътреобщностна доставка на стоки', basis: 'чл. 53, ал. 1 във вр. с чл. 7 ЗДДС', rate: 0, cell: 'кл. 15', only: ['eu'], common: true },
  { id: 'export', kind: 'zero', label: 'Износ на стоки извън ЕС', basis: 'чл. 28 ЗДДС', rate: 0, cell: 'кл. 14', common: true },
  { id: 'pass', kind: 'zero', label: 'Международен превоз на пътници', basis: 'чл. 29 ЗДДС', rate: 0, cell: 'кл. 14' },
  { id: 'goods', kind: 'zero', label: 'Международен превоз на стоки, спедиция, куриер', basis: 'чл. 30 ЗДДС', rate: 0, cell: 'кл. 14' },
  { id: 'ships', kind: 'zero', label: 'Кораби и самолети в международни рейсове', basis: 'чл. 31 ЗДДС', rate: 0, cell: 'кл. 14' },
  { id: 'noneu', kind: 'zero', label: 'Необщностни стоки и услугите по тях', basis: 'чл. 32 ЗДДС', rate: 0, cell: 'кл. 14' },
  { id: 'work', kind: 'zero', label: 'Работа по стоки, които напускат ЕС', basis: 'чл. 33 ЗДДС', rate: 0, cell: 'кл. 14', only: ['eu', 'nonEu'] },
  { id: 'agent', kind: 'zero', label: 'Посредник по доставка с 0 %', basis: 'чл. 36 ЗДДС', rate: 0, cell: 'кл. 14' },
  { id: 'import', kind: 'zero', label: 'Услуги, свързани с внос', basis: 'чл. 36а ЗДДС', rate: 0, cell: 'кл. 14' },
  { id: 'eusvc', kind: 'abroad', label: 'Услуга за фирма от ЕС', basis: 'чл. 21, ал. 2 ЗДДС, обратно начисляване', rate: 0, cell: 'кл. 17', only: ['eu'], common: true },
  { id: 'nonsvc', kind: 'abroad', label: 'Услуга за клиент извън ЕС', basis: 'чл. 21, ал. 2 ЗДДС', rate: 0, cell: 'кл. 18', only: ['nonEu'], common: true },
  { id: 'health', kind: 'exempt', label: 'Здравни услуги', basis: 'чл. 39 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'social', kind: 'exempt', label: 'Социални услуги и осигуряване', basis: 'чл. 40 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'edu', kind: 'exempt', label: 'Образование, частни уроци, спорт', basis: 'чл. 41 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'culture', kind: 'exempt', label: 'Култура: билети за театър, музей, концерт', basis: 'чл. 42 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'npo', kind: 'exempt', label: 'Нестопанска организация', basis: 'чл. 44 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'land', kind: 'exempt', label: 'Земя: продажба, наем, аренда', basis: 'чл. 45, ал. 1 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'old', kind: 'exempt', label: 'Сграда, която не е нова', basis: 'чл. 45, ал. 3 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'home', kind: 'exempt', label: 'Наем на жилище на физическо лице', basis: 'чл. 45, ал. 4 ЗДДС', rate: 0, cell: 'кл. 19', only: ['person'] },
  { id: 'credit', kind: 'exempt', label: 'Кредит, лихва, лизинг', basis: 'чл. 46, ал. 1, т. 1 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'pay', kind: 'exempt', label: 'Плащания, сметки, валута, ценни книжа', basis: 'чл. 46, ал. 1 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'ins', kind: 'exempt', label: 'Застраховане', basis: 'чл. 47 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'gamble', kind: 'exempt', label: 'Хазарт', basis: 'чл. 48 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'post', kind: 'exempt', label: 'Пощенски марки и универсална пощенска услуга', basis: 'чл. 49 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'nocredit', kind: 'exempt', label: 'Стока, по която не е ползван данъчен кредит', basis: 'чл. 50, ал. 1 ЗДДС', rate: 0, cell: 'кл. 19' },
  { id: 'waste', kind: 'reverse', label: 'Отпадъци и услуги по тях', basis: 'обратно начисляване по чл. 163а, ал. 2 ЗДДС', rate: 0, cell: 'кл. 11 без данък, код 01', only: ['bg'] },
  { id: 'grain', kind: 'reverse', label: 'Зърно и маслодайни култури', basis: 'обратно начисляване по чл. 163а, ал. 2 ЗДДС', rate: 0, cell: 'кл. 11 без данък, код 02', only: ['bg'] },
];

const VARIANTS = [
  { key: 'D', name: 'A + C: ставка с едно докосване, основание от списъка' },
  { key: 'A', name: 'търсене в списъка' },
  { key: 'B', name: 'чести отгоре, всички в лист' },
  { key: 'C', name: 'първо ставка, после основание' },
] as const;

const COUNTERPARTIES: readonly { readonly key: Counterparty; readonly name: string; readonly title: string }[] = [
  { key: 'bg', name: 'БГ фирма', title: 'ДСВ Технолоджис ЕООД · BG206510866' },
  { key: 'eu', name: 'фирма от ЕС', title: 'Nordwind Logistik GmbH · DE811234567' },
  { key: 'nonEu', name: 'извън ЕС', title: 'Acme Corp. · САЩ' },
  { key: 'person', name: 'физ. лице', title: 'Иван Георгиев' },
];

// The VAT of a line: a case of the list, or a free basis with the kind the person picked.
type Choice = { readonly type: 'case'; readonly id: string } | { readonly type: 'free'; readonly kind: Exclude<Kind, 'vat'>; readonly text: string };

function allowed(cp: Counterparty): readonly Treatment[] {
  return TREATMENTS.filter((t) => t.only === undefined || t.only.includes(cp));
}

function treatmentOf(id: string): Treatment | undefined {
  return TREATMENTS.find((t) => t.id === id);
}

// What the field shows for a choice.
function labelOf(choice: Choice): string {
  if (choice.type === 'free') return `${KIND_SHORT[choice.kind].name}: ${choice.text === '' ? 'основание…' : choice.text}`;
  const t = treatmentOf(choice.id);
  if (t === undefined) return '';
  return t.kind === 'vat' ? t.label : `Без ДДС: ${t.label}`;
}

function basisOf(choice: Choice): string | null {
  if (choice.type === 'free') return choice.text.trim() === '' ? null : choice.text.trim();
  return treatmentOf(choice.id)?.basis ?? null;
}

function rateOf(choice: Choice): number {
  return choice.type === 'free' ? 0 : (treatmentOf(choice.id)?.rate ?? 0);
}

function money(n: number): string {
  return `${n.toLocaleString('bg-BG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
}

// The search of the list: the name, the article, or the words of the kind („застраховка“, „чл. 46“, „освободена“).
function matches(t: Treatment, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (s === '') return true;
  return `${t.label} ${t.basis ?? ''} ${KIND_NAMES[t.kind]}`.toLowerCase().includes(s);
}

function grouped(list: readonly Treatment[]): readonly { readonly kind: Kind; readonly items: readonly Treatment[] }[] {
  const kinds: readonly Kind[] = ['vat', 'zero', 'abroad', 'exempt', 'reverse'];
  return kinds.map((kind) => ({ kind, items: list.filter((t) => t.kind === kind) })).filter((g) => g.items.length > 0);
}

// One row of the list: the name, and under it the basis that goes on the invoice.
function CaseRow({ t, chosen, onPick }: { readonly t: Treatment; readonly chosen: boolean; readonly onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} className={`flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left hover:bg-secondary ${chosen ? 'bg-secondary' : ''}`}>
      <CheckIcon aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${chosen ? '' : 'invisible'}`} />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium wrap-break-word">{t.label}</span>
        {t.basis !== null && <span className="block text-xs text-muted-foreground wrap-break-word">{t.basis}</span>}
      </span>
    </button>
  );
}

// The free basis: first the kind (it decides the cell of the declaration), then the text that goes on the invoice.
function FreeBasis({ value, onChange, onDone }: { readonly value: Extract<Choice, { type: 'free' }>; readonly onChange: (c: Choice) => void; readonly onDone?: () => void }) {
  const kinds = Object.keys(KIND_SHORT) as Exclude<Kind, 'vat'>[];
  return (
    <div className="flex flex-col gap-3 rounded-xl border p-3">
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
        <p className="text-xs text-muted-foreground wrap-break-word">{`${KIND_SHORT[value.kind].hint} · ${KIND_SHORT[value.kind].cell}`}</p>
      </div>
      <FormField name="freeBasis" label="Основание за неначисляване на ДДС" hint="Пише се на фактурата така, както е тук. Например: „чл. 41, т. 2 ЗДДС“.">
        <Textarea rows={2} value={value.text} onChange={(e) => onChange({ ...value, text: e.target.value })} placeholder="чл. … ЗДДС" />
      </FormField>
      {onDone !== undefined && (
        <Button type="button" size="sm" className="self-start" disabled={value.text.trim() === ''} onClick={onDone}>
          Готово
        </Button>
      )}
    </div>
  );
}

// A: one field; it opens a list with a search on top, grouped by kind, and „Друго основание…“ at the end.
function PickerA({ cp, choice, onChange }: { readonly cp: Counterparty; readonly choice: Choice; readonly onChange: (c: Choice) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const list = allowed(cp).filter((t) => matches(t, q));
  return (
    <div className="flex flex-col gap-2">
      <FormField name="lines.0.vat" label="ДДС">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button type="button" className="flex h-10 w-full items-center justify-between gap-2 rounded-xl border bg-background px-3 text-left text-sm">
              <span className="min-w-0 truncate">{labelOf(choice)}</span>
              <ChevronDown aria-hidden="true" className="size-4 shrink-0" />
            </button>
          </PopoverTrigger>
          <PopoverContent label="ДДС на реда" align="start" className="flex max-h-[70dvh] w-[min(26rem,calc(100vw-2rem))] flex-col gap-1 p-2">
            <div className="relative">
              <SearchIcon aria-hidden="true" className="absolute top-3 left-3 size-4 text-muted-foreground" />
              <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Търси: застраховка, наем, чл. 46…" className="pl-9" />
            </div>
            <div className="min-h-0 overflow-y-auto">
              {grouped(list).map((g) => (
                <div key={g.kind} className="pt-2">
                  <p className="px-2 pb-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">{KIND_NAMES[g.kind]}</p>
                  {g.items.map((t) => (
                    <CaseRow
                      key={t.id}
                      t={t}
                      chosen={choice.type === 'case' && choice.id === t.id}
                      onPick={() => {
                        onChange({ type: 'case', id: t.id });
                        setOpen(false);
                      }}
                    />
                  ))}
                </div>
              ))}
              {list.length === 0 && <p className="px-2 py-3 text-sm text-muted-foreground">{`Няма случай „${q}“. Напиши основанието свободно отдолу.`}</p>}
              <button
                type="button"
                onClick={() => {
                  onChange({ type: 'free', kind: 'exempt', text: q.trim() });
                  setOpen(false);
                }}
                className="mt-2 flex w-full items-center gap-2 rounded-xl border-t px-2 py-3 text-left text-sm font-medium hover:bg-secondary"
              >
                <PencilLine aria-hidden="true" className="size-4 shrink-0" />
                <span className="min-w-0 wrap-break-word">{q.trim() === '' ? 'Друго основание…' : `Друго основание: „${q.trim()}“`}</span>
              </button>
            </div>
          </PopoverContent>
        </Popover>
      </FormField>
      {choice.type === 'free' && <FreeBasis value={choice} onChange={onChange} />}
    </div>
  );
}

// B: the common cases for this counterparty as chips; „Всички основания…“ opens a sheet with the whole list.
function PickerB({ cp, choice, onChange }: { readonly cp: Counterparty; readonly choice: Choice; readonly onChange: (c: Choice) => void }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [free, setFree] = useState<Extract<Choice, { type: 'free' }> | null>(null);
  const chips = allowed(cp).filter((t) => t.common === true || t.id === 's9');
  const chosenInChips = choice.type === 'case' && chips.some((t) => t.id === choice.id);
  const list = allowed(cp).filter((t) => matches(t, q));
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">ДДС</p>
      <div className="flex flex-wrap gap-1.5">
        {chips.map((t) => {
          const on = choice.type === 'case' && choice.id === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onChange({ type: 'case', id: t.id })}
              className={`rounded-full border px-3 py-1.5 text-sm ${on ? 'border-foreground bg-foreground text-background' : 'hover:bg-secondary'}`}
            >
              {t.kind === 'vat' ? t.label.split(':')[0] : t.label}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={`rounded-full border px-3 py-1.5 text-sm ${!chosenInChips ? 'border-foreground bg-foreground text-background' : 'hover:bg-secondary'}`}
        >
          {chosenInChips ? 'Без ДДС: друго…' : `${labelOf(choice)} · смени`}
        </button>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent className="w-[min(32rem,100vw)] rounded-l-none sm:rounded-l-3xl">
          <SheetHeader>
            <SheetTitle>Основание без ДДС</SheetTitle>
            <SheetDescription>Всички случаи по ЗДДС за този контрагент. Основанието се пише на фактурата.</SheetDescription>
          </SheetHeader>
          {free === null ? (
            <>
              <div className="relative">
                <SearchIcon aria-hidden="true" className="absolute top-3 left-3 size-4 text-muted-foreground" />
                <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Търси: застраховка, наем, чл. 46…" className="pl-9" />
              </div>
              <div className="flex flex-col">
                {grouped(list.filter((t) => t.kind !== 'vat')).map((g) => (
                  <div key={g.kind} className="pt-2">
                    <p className="px-2 pb-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">{KIND_NAMES[g.kind]}</p>
                    {g.items.map((t) => (
                      <CaseRow
                        key={t.id}
                        t={t}
                        chosen={choice.type === 'case' && choice.id === t.id}
                        onPick={() => {
                          onChange({ type: 'case', id: t.id });
                          setOpen(false);
                        }}
                      />
                    ))}
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => setFree({ type: 'free', kind: 'exempt', text: q.trim() })}
                  className="mt-2 flex items-center gap-2 rounded-xl border-t px-2 py-3 text-left text-sm font-medium hover:bg-secondary"
                >
                  <PencilLine aria-hidden="true" className="size-4 shrink-0" />
                  Друго основание, написано от мен…
                </button>
              </div>
            </>
          ) : (
            <FreeBasis
              value={free}
              onChange={(c) => setFree(c.type === 'free' ? c : null)}
              onDone={() => {
                onChange(free);
                setFree(null);
                setOpen(false);
              }}
            />
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

// C: first the rate as three buttons, as most invoices are 20 %; „Без ДДС“ opens the field of the basis: type, and the
// list suggests the cases; a text not in the list is kept as a free basis with its kind.
function PickerC({ cp, choice, onChange }: { readonly cp: Counterparty; readonly choice: Choice; readonly onChange: (c: Choice) => void }) {
  const rate = choice.type === 'case' && choice.id === 's20' ? '20' : choice.type === 'case' && choice.id === 's9' ? '9' : '0';
  const [text, setText] = useState('');
  const [focus, setFocus] = useState(false);
  const zeroList = allowed(cp).filter((t) => t.kind !== 'vat');
  const shown = zeroList.filter((t) => matches(t, text)).slice(0, 8);
  return (
    <div className="flex flex-col gap-2">
      <Segmented
        label="ДДС"
        options={[
          { value: '20', label: '20 %' },
          { value: '9', label: '9 %' },
          { value: '0', label: 'Без ДДС' },
        ]}
        value={rate}
        onValueChange={(v) => {
          if (v === '20') onChange({ type: 'case', id: 's20' });
          else if (v === '9') onChange({ type: 'case', id: 's9' });
          else onChange({ type: 'free', kind: 'exempt', text: '' });
        }}
        wide
      />
      {rate === '0' && (
        <div className="flex flex-col gap-2">
          <FormField name="lines.0.basis" label="Основание за неначисляване на ДДС" hint="Избери от списъка или напиши свое.">
            <div className="relative">
              <Input
                value={choice.type === 'free' ? choice.text : (basisOf(choice) ?? '')}
                onFocus={() => setFocus(true)}
                onBlur={() => window.setTimeout(() => setFocus(false), 150)}
                onChange={(e) => {
                  setText(e.target.value);
                  onChange({ type: 'free', kind: choice.type === 'free' ? choice.kind : 'exempt', text: e.target.value });
                }}
                placeholder="Търси или пиши: застраховка, чл. 46…"
              />
              {focus && shown.length > 0 && (
                <div className="absolute inset-x-0 top-11 z-20 max-h-72 overflow-y-auto rounded-2xl border bg-popover p-1 shadow-lg">
                  {shown.map((t) => (
                    <CaseRow
                      key={t.id}
                      t={t}
                      chosen={choice.type === 'case' && choice.id === t.id}
                      onPick={() => {
                        onChange({ type: 'case', id: t.id });
                        setText('');
                      }}
                    />
                  ))}
                </div>
              )}
            </div>
          </FormField>
          {choice.type === 'case' && treatmentOf(choice.id) !== undefined && (
            <p className="text-xs text-muted-foreground wrap-break-word">{`${treatmentOf(choice.id)?.label} · ${KIND_SHORT[treatmentOf(choice.id)?.kind as Exclude<Kind, 'vat'>].name} · ${treatmentOf(choice.id)?.cell}`}</p>
          )}
          {choice.type === 'free' && choice.text.trim() !== '' && (
            <div className="flex flex-col gap-1">
              <p className="text-xs text-muted-foreground">Не е от списъка. Какъв е случаят? От него зависи клетката на справката-декларация.</p>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(KIND_SHORT) as Exclude<Kind, 'vat'>[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onChange({ ...choice, kind: k })}
                    className={`rounded-full border px-3 py-1 text-sm ${choice.kind === k ? 'border-foreground bg-foreground text-background' : 'hover:bg-secondary'}`}
                  >
                    {KIND_SHORT[k].name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// D, Yoan's mix of A and C: the rate as three buttons, one tap each way. „Без ДДС“ opens A's list of the cases without
// VAT (grouped, searchable, the basis under each, „Друго основание…“ at the end) right under the buttons; the chosen
// case stays as a card with „Смени“. Back to 20 % is one tap, and „Без ДДС“ again brings back the case chosen before.
function PickerD({ cp, choice, onChange }: { readonly cp: Counterparty; readonly choice: Choice; readonly onChange: (c: Choice) => void }) {
  const rate = choice.type === 'case' && choice.id === 's20' ? '20' : choice.type === 'case' && choice.id === 's9' ? '9' : '0';
  const [last, setLast] = useState<Choice | null>(rate === '0' ? choice : null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const list = allowed(cp).filter((t) => t.kind !== 'vat' && matches(t, q));
  const pick = (c: Choice): void => {
    onChange(c);
    setLast(c);
    setOpen(false);
    setQ('');
  };
  const rateButton = (value: '20' | '9' | '0', label: string, onClick: () => void) => (
    <button
      key={value}
      type="button"
      aria-pressed={rate === value}
      onClick={onClick}
      className={`h-10 flex-1 rounded-xl border px-2 text-sm font-medium ${rate === value ? 'border-foreground bg-foreground text-background' : 'bg-background hover:bg-secondary'}`}
    >
      {label}
    </button>
  );
  const chosen = choice.type === 'case' ? treatmentOf(choice.id) : undefined;
  return (
    <div className="flex flex-col gap-2">
      <div role="group" aria-label="ДДС" className="flex flex-col gap-1.5">
        <p className="text-sm font-medium">ДДС</p>
        <div className="flex gap-1.5">
          {rateButton('20', '20 %', () => {
            onChange({ type: 'case', id: 's20' });
            setOpen(false);
          })}
          {rateButton('9', '9 %', () => {
            onChange({ type: 'case', id: 's9' });
            setOpen(false);
          })}
          {rateButton('0', 'Без ДДС', () => {
            if (rate !== '0' && last !== null) onChange(last);
            else setOpen(true);
          })}
        </div>
      </div>
      {rate === '0' && !open && (
        <div className="flex items-start justify-between gap-2 rounded-xl border bg-secondary/50 p-2.5">
          <div className="min-w-0">
            <p className="text-sm font-medium wrap-break-word">
              {choice.type === 'free' ? `Друго основание · ${KIND_SHORT[choice.kind].name}` : (chosen?.label ?? '')}
            </p>
            <p className="text-xs text-muted-foreground wrap-break-word">{basisOf(choice) ?? 'Напиши основанието.'}</p>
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
              <Input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Търси: застраховка, наем, чл. 46…" className="pl-9" />
            </div>
            <button type="button" aria-label="Затвори списъка" className="rounded-full p-2 hover:bg-secondary" onClick={() => setOpen(false)}>
              <XIcon aria-hidden="true" className="size-4" />
            </button>
          </div>
          <div className="max-h-[55dvh] min-h-0 overflow-y-auto">
            {grouped(list).map((g) => (
              <div key={g.kind} className="pt-2">
                <p className="px-2 pb-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">{KIND_NAMES[g.kind]}</p>
                {g.items.map((t) => (
                  <CaseRow key={t.id} t={t} chosen={choice.type === 'case' && choice.id === t.id} onPick={() => pick({ type: 'case', id: t.id })} />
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
      {choice.type === 'free' && !open && (
        <FreeBasis
          value={choice}
          onChange={(c) => {
            onChange(c);
            setLast(c);
          }}
        />
      )}
      <p className="text-xs text-muted-foreground">Смяната между 20 % и „Без ДДС“ е с едно докосване. Основанието, избрано веднъж, се помни.</p>
    </div>
  );
}

// The totals: a row per VAT of the lines, and under them every basis, as the invoice prints it (чл. 114, ал. 1, т. 12).
function Totals({ lines }: { readonly lines: readonly { readonly choice: Choice; readonly net: number }[] }) {
  const vat = lines.reduce((s, l) => s + (l.net * rateOf(l.choice)) / 100, 0);
  const net = lines.reduce((s, l) => s + l.net, 0);
  const bases = [...new Set(lines.map((l) => basisOf(l.choice)).filter((b): b is string => b !== null))];
  return (
    <dl className="flex flex-col gap-1 rounded-xl bg-secondary p-3 text-sm">
      {lines.map((l, i) => (
        <div key={i} className="flex justify-between gap-3">
          <dt className="min-w-0 text-muted-foreground wrap-break-word">{rateOf(l.choice) > 0 ? `Основа ${rateOf(l.choice)} %` : `Основа без ДДС: ${labelOf(l.choice).replace('Без ДДС: ', '')}`}</dt>
          <dd className="shrink-0 tabular-nums">{money(l.net)}</dd>
        </div>
      ))}
      <div className="flex justify-between gap-3">
        <dt className="text-muted-foreground">Общо ДДС</dt>
        <dd className="tabular-nums">{money(vat)}</dd>
      </div>
      <div className="flex justify-between gap-3 border-t pt-2 text-base font-semibold">
        <dt>За плащане</dt>
        <dd className="tabular-nums">{money(net + vat)}</dd>
      </div>
      {bases.length > 0 && (
        <div className="pt-1 text-xs text-muted-foreground">
          <p>Основание за неначисляване на ДДС:</p>
          <ul className="list-disc pl-5">
            {bases.map((b) => (
              <li key={b} className="wrap-break-word">
                {b}
              </li>
            ))}
          </ul>
        </div>
      )}
    </dl>
  );
}

export function VatBasisPrototypeScreen() {
  const search = useSearch({ strict: false });
  const navigate = useNavigate();
  const variant = VARIANTS.some((v) => v.key === search.v) ? (search.v as string) : 'D';
  const cp = COUNTERPARTIES.find((c) => c.key === search.cp)?.key ?? 'bg';
  const [choice, setChoice] = useState<Choice>({ type: 'case', id: 's20' });
  const [quantity, setQuantity] = useState<string | null>('23');
  const [price, setPrice] = useState<string | null>('290');
  const net = useMemo(() => Number((quantity ?? '0').replace(',', '.')) * Number((price ?? '0').replace(',', '.')) || 0, [quantity, price]);
  const second: Choice = { type: 'case', id: 's20' };
  const left: string[] = [];
  if (choice.type === 'free' && choice.text.trim() === '') left.push('Ред 1: напиши основанието за неначисляване на ДДС.');
  const go = (next: { v?: string; cp?: string }): void => void navigate({ to: '/prototype/bez-dds', search: { v: variant, cp, ...next } as never });
  const Picker = variant === 'D' ? PickerD : variant === 'A' ? PickerA : variant === 'B' ? PickerB : PickerC;
  const basis = basisOf(choice);

  return (
    <div className="min-h-dvh bg-canvas px-3 py-6 pb-28 md:px-8">
      <div className="mx-auto flex max-w-[40rem] flex-col gap-4">
        <Alert>
          <AlertDescription>Прототип: данните са измислени, нищо не се записва. Стрелките долу сменят варианта, бутоните — контрагента. D е смесицата от A и C.</AlertDescription>
        </Alert>
        <section aria-label="Документ" className="flex flex-col gap-4 rounded-3xl bg-card p-card">
          <div className="flex flex-col gap-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">
              Фактура <span className="rounded-full bg-secondary px-2 py-0.5">Чернова</span>
            </p>
            <h2 className="text-lg font-bold tabular-nums">0000000114</h2>
            <p className="text-sm wrap-break-word">{`До: ${COUNTERPARTIES.find((c) => c.key === cp)?.title ?? ''}`}</p>
          </div>
          <div className="flex flex-col gap-3 rounded-2xl border p-3">
            <FormField name="lines.0.name" label="Продукт или услуга">
              <Input value="Frontend Developer" readOnly />
            </FormField>
            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-3">
                <FormField name="lines.0.quantity" label="К-во">
                  <DecimalInput value={quantity} onChange={setQuantity} />
                </FormField>
              </div>
              <div className="col-span-4">
                <FormField name="lines.0.unit" label="Мярка">
                  <Input value="ден" readOnly />
                </FormField>
              </div>
              <div className="col-span-5">
                <FormField name="lines.0.unitPrice" label="Единична цена">
                  <DecimalInput value={price} onChange={setPrice} />
                </FormField>
              </div>
            </div>
            <Picker key={`${variant}-${cp}`} cp={cp} choice={choice} onChange={setChoice} />
            <div className="flex items-baseline justify-between gap-3">
              <p className="min-w-0 text-xs text-muted-foreground wrap-break-word">{basis === null ? '' : `Основание: ${basis}`}</p>
              <p className="shrink-0 font-semibold tabular-nums">{money(net)}</p>
            </div>
          </div>
          <Totals
            lines={[
              { choice, net },
              { choice: second, net: 120 },
            ]}
          />
          <p className="text-xs text-muted-foreground">Вторият ред („Хостинг“, 120,00 €, 20 %) е само за да се види фактура с два вида ДДС.</p>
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
      </div>
      <PrototypeSwitcher variants={VARIANTS} current={variant} onChange={(v) => go({ v })}>
        {COUNTERPARTIES.map((c) => (
          <button key={c.key} type="button" className={`rounded-full px-2 py-1 ${c.key === cp ? 'bg-white text-black' : 'hover:bg-white/15'}`} onClick={() => go({ cp: c.key })}>
            {c.name}
          </button>
        ))}
      </PrototypeSwitcher>
    </div>
  );
}
