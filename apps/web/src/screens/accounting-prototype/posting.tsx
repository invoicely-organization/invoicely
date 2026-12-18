/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway: „Осчетоводяване“, how a sales invoice or an expense gets its entry.
//   A  Invoicely proposes the entry of every document (from the product, the counterparty, the earlier expenses of the
//      supplier, the VAT of the document, the AI of the scan) and says why; the person approves it, changes an account,
//      or approves all plain ones at once. The document is „Осчетоводен“ when approved.
//   B  Invoicely posts by itself when a sales invoice is issued or an expense confirmed; only a document with a real
//      choice (an asset or a cost, VAT credit or not) waits for the person. A wrong entry is reversed and posted again.
//   C  The person writes the entry like in a classic accounting program: Дт/Кт lines, an account and a sum each, with
//      a template to start from; also an entry without a document (a bank statement, a cash payment).
import { useEffect, useState } from 'react';
import { ArrowRight, Check, CircleHelp, Plus, RotateCcw, Sparkles, Trash2, Zap } from 'lucide-react';
import { Button } from '../../components/button';
import { FilterChip } from '../../components/filter-chip';
import { Input } from '../../components/input';
import { KpiTile } from '../../components/kpi-tile';
import { StatusBadge } from '../../components/status-badge';
import { cn } from '../../components/utils';
import { formatMoney } from '../../helpers/money';
import type { VariantProps } from './accounting-prototype-screen';
import { amountsOf, date, isBalanced, POSTABLE, post, addManual, reverse, reset, useBooks, type Line, type WaitingDocument } from './data';
import { BalanceCheck, EntryT, Money, Panel } from './ui';

const KIND = { sale: 'Продажба', expense: 'Разход' } as const;

function DocHead({ doc }: { readonly doc: WaitingDocument }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">
          {KIND[doc.source]} · {doc.document} · {date(doc.date)}
        </p>
        <p className="truncate font-semibold">{doc.counterparty}</p>
        <p className="text-sm text-muted-foreground">{doc.text}</p>
      </div>
      <p className="text-lg font-semibold tabular-nums">{formatMoney(doc.grossCents, 'EUR')}</p>
    </div>
  );
}

// The answers to the question of a document, each with the lines it gives.
function answers(doc: WaitingDocument): readonly { readonly label: string; readonly lines: readonly Line[] }[] {
  const { base, vat, gross } = amountsOf(doc);
  if (doc.id === 'e5')
    return [
      { label: 'Да, без данъчен кредит', lines: doc.proposal },
      { label: 'Товарен е, с пълен кредит', lines: [{ side: 'D', account: '601-02', cents: 8_000 }, { side: 'D', account: '4531', cents: 1_600 }, { side: 'K', account: '401', analytic: doc.counterparty, cents: gross }] },
    ];
  if (doc.id === 'e6')
    return [
      { label: 'Дълготраен актив (203)', lines: doc.proposal },
      { label: 'Разход за материали (601)', lines: [{ side: 'D', account: '601-01', cents: base }, { side: 'D', account: '4531', cents: vat }, { side: 'K', account: '401', analytic: doc.counterparty, cents: gross }] },
    ];
  return [];
}

function AccountSelect({ value, onChange, className }: { readonly value: string; readonly onChange: (v: string) => void; readonly className?: string }) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={cn('h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-base hover:border-foreground md:text-sm', className)}
    >
      <option value="">Сметка…</option>
      {POSTABLE.map((a) => (
        <option key={a.code} value={a.code}>
          {a.code} {a.name}
        </option>
      ))}
    </select>
  );
}

/* ------------------------------------------------------------------ A ------------------------------------------------------------------ */

export function PostingA({ onGo }: VariantProps) {
  const { waiting, entries } = useBooks();
  const [filter, setFilter] = useState<'all' | 'sale' | 'expense' | 'question'>('all');
  const [editing, setEditing] = useState<string | null>(null);
  const [changed, setChanged] = useState<Record<string, readonly Line[]>>({});
  const [chosen, setChosen] = useState<Record<string, number>>({});
  const plain = waiting.filter((d) => d.question === undefined);
  const shown = waiting.filter((d) => (filter === 'all' ? true : filter === 'question' ? d.question !== undefined : d.source === filter));
  const linesOf = (d: WaitingDocument) => changed[d.id] ?? d.proposal;
  const postedToday = entries.filter((e) => e.how === 'approved' && e.date >= '2026-12-15');

  return (
    <div className="flex flex-col gap-3">
      <Panel className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            <span className="font-semibold">{waiting.length} документа чакат осчетоводяване</span>
            <span className="text-muted-foreground"> · декември 2026</span>
          </p>
          {plain.length > 0 && (
            <Button type="button" onClick={() => plain.forEach((d) => post(d.id, linesOf(d)))}>
              <Check aria-hidden="true" />
              Осчетоводи {plain.length} без въпрос
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <FilterChip pressed={filter === 'all'} count={waiting.length} onClick={() => setFilter('all')}>Всички</FilterChip>
          <FilterChip pressed={filter === 'sale'} count={waiting.filter((d) => d.source === 'sale').length} onClick={() => setFilter('sale')}>Продажби</FilterChip>
          <FilterChip pressed={filter === 'expense'} count={waiting.filter((d) => d.source === 'expense').length} onClick={() => setFilter('expense')}>Разходи</FilterChip>
          <FilterChip pressed={filter === 'question'} count={waiting.length - plain.length} onClick={() => setFilter('question')}>С въпрос</FilterChip>
        </div>
      </Panel>

      {waiting.length === 0 && (
        <Panel className="flex flex-col items-start gap-2 py-8 text-center">
          <p className="w-full font-semibold">Всичко за декември е осчетоводено.</p>
          <Button type="button" variant="outline" className="mx-auto" onClick={() => onGo('journal', {})}>
            Към статиите <ArrowRight aria-hidden="true" />
          </Button>
        </Panel>
      )}

      {shown.map((d) => {
        const lines = linesOf(d);
        const edit = editing === d.id;
        return (
          <Panel key={d.id} className="flex flex-col gap-3">
            <DocHead doc={d} />
            {d.question !== undefined && (
              <div className="flex flex-col gap-2 rounded-2xl bg-warning-soft p-3 text-sm">
                <p className="flex gap-2">
                  <CircleHelp aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
                  {d.question}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {answers(d).map((a, i) => (
                    <FilterChip
                      key={a.label}
                      pressed={(chosen[d.id] ?? 0) === i}
                      onClick={() => {
                        setChosen({ ...chosen, [d.id]: i });
                        setChanged({ ...changed, [d.id]: a.lines });
                      }}
                    >
                      {a.label}
                    </FilterChip>
                  ))}
                </div>
              </div>
            )}
            <div className="rounded-2xl bg-secondary p-3">
              <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-primary-text">
                <Sparkles aria-hidden="true" className="size-3.5" />
                Предложена статия
              </p>
              {edit ? (
                <ul className="flex flex-col gap-2">
                  {lines.map((l, i) => (
                    <li key={i} className="grid grid-cols-[2.5rem_1fr_auto] items-center gap-2 text-sm">
                      <span className="text-xs font-semibold text-muted-foreground">{l.side === 'D' ? 'Дт' : 'Кт'}</span>
                      <AccountSelect value={l.account} onChange={(v) => setChanged({ ...changed, [d.id]: lines.map((x, j) => (j === i ? { ...x, account: v, why: 'избрано от човека' } : x)) })} />
                      <Money cents={l.cents} />
                    </li>
                  ))}
                </ul>
              ) : (
                <EntryT lines={lines} why />
              )}
            </div>
            {d.note !== undefined && <p className="text-xs text-muted-foreground">{d.note}</p>}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {edit && <span className="mr-auto text-xs text-muted-foreground">Следващия път Invoicely предлага същото за този контрагент.</span>}
              <Button type="button" variant="outline" onClick={() => setEditing(edit ? null : d.id)}>
                {edit ? 'Готово' : 'Промени сметките'}
              </Button>
              <Button type="button" onClick={() => post(d.id, lines)}>
                <Check aria-hidden="true" />
                Осчетоводи
              </Button>
            </div>
          </Panel>
        );
      })}

      {postedToday.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Осчетоводени сега: {postedToday.map((e) => e.document).join(', ')}.{' '}
          <Button type="button" variant="link" size="inline" onClick={() => onGo('journal', {})}>
            Виж в статиите
          </Button>
        </p>
      )}
      <ResetLink />
    </div>
  );
}

function ResetLink() {
  return (
    <p className="text-xs text-muted-foreground">
      Прототип: данните са в паметта.{' '}
      <Button type="button" variant="link" size="inline" onClick={reset}>
        Започни отначало
      </Button>
    </p>
  );
}

/* ------------------------------------------------------------------ B ------------------------------------------------------------------ */

export function PostingB({ onGo }: VariantProps) {
  const { waiting, entries } = useBooks();
  const [open, setOpen] = useState<number | null>(null);
  // What B means: a plain document is posted the moment it is issued or confirmed, with nobody asked.
  useEffect(() => {
    for (const d of waiting) if (d.question === undefined) post(d.id, d.proposal, 'auto');
  }, []);
  const auto = entries.filter((e) => e.how === 'auto');
  const questions = waiting.filter((d) => d.question !== undefined);
  const recent = [...entries].filter((e) => e.source !== 'manual').reverse();

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <KpiTile label="Осчетоводени сами" value={String(auto.length)} description="при издаване или потвърждение" />
        <KpiTile label="Искат решение" value={String(questions.length)} variant={questions.length > 0 ? 'hot' : 'default'} description="без тях декември не се приключва" />
        <KpiTile className="max-md:col-span-2" label="Статии за декември" value={String(entries.length)} description="и ръчните от банката" />
      </div>

      {questions.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="px-1 text-sm font-semibold">Искат решение</h2>
          {questions.map((d) => (
            <Panel key={d.id} className="flex flex-col gap-3">
              <DocHead doc={d} />
              <p className="flex gap-2 text-sm">
                <CircleHelp aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-warning" />
                {d.question}
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                {answers(d).map((a, i) => (
                  <Button key={a.label} type="button" variant={i === 0 ? 'default' : 'outline'} className="h-auto min-h-10 py-2 whitespace-normal" onClick={() => post(d.id, a.lines)}>
                    {a.label}
                  </Button>
                ))}
              </div>
            </Panel>
          ))}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-sm font-semibold">Осчетоводени документи</h2>
        <Panel className="p-0 md:p-0">
          <ul>
            {recent.map((e) => (
              <li key={e.no} className="border-b last:border-0">
                <button type="button" className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-secondary md:px-4" onClick={() => setOpen(open === e.no ? null : e.no)} aria-expanded={open === e.no}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{e.counterparty}</span>
                    <span className="block truncate text-xs text-muted-foreground">
                      {e.document} · {date(e.date)} · {[...new Set(e.lines.map((l) => l.account))].join(', ')}
                    </span>
                  </span>
                  {e.how === 'auto' ? <StatusBadge tone="success" label="Сам" /> : e.reverses !== undefined ? <StatusBadge tone="error" label="Сторно" /> : <StatusBadge tone="neutral" label="Одобрена" />}
                  <Money cents={e.lines.filter((l) => l.side === 'D').reduce((s, l) => s + l.cents, 0)} className="text-sm font-semibold" />
                </button>
                {open === e.no && (
                  <div className="flex flex-col gap-3 bg-secondary px-3 py-3 md:px-4">
                    <EntryT lines={e.lines} />
                    {e.reverses === undefined && (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">Осчетоводена статия не се променя: сторнира се и документът се осчетоводява наново.</span>
                        <Button type="button" size="sm" variant="outline" onClick={() => reverse(e.no)}>
                          <RotateCcw aria-hidden="true" />
                          Сторнирай
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Panel>
        <p className="px-1 text-sm">
          <Button type="button" variant="link" size="inline" onClick={() => onGo('accounts', { v: 'C' })}>
            Откъде Invoicely знае сметките: правилата
          </Button>
        </p>
      </section>
      <ResetLink />
    </div>
  );
}

/* ------------------------------------------------------------------ C ------------------------------------------------------------------ */

type Template = 'proposal' | 'sale20' | 'sale0' | 'exp20' | 'expNoCredit' | 'reverse' | 'empty';
const TEMPLATES: readonly { readonly key: Template; readonly name: string }[] = [
  { key: 'proposal', name: 'Предложението на Invoicely' },
  { key: 'sale20', name: 'Продажба на услуга с ДДС' },
  { key: 'sale0', name: 'Продажба без ДДС' },
  { key: 'exp20', name: 'Разход с пълен данъчен кредит' },
  { key: 'expNoCredit', name: 'Разход без право на данъчен кредит' },
  { key: 'reverse', name: 'Услуга от ЕС, обратно начисляване' },
  { key: 'empty', name: 'Празна' },
];

interface EditLine {
  readonly side: 'D' | 'K';
  readonly account: string;
  readonly analytic: string;
  readonly amount: string;
}

function fromTemplate(t: Template, doc: WaitingDocument | undefined): EditLine[] {
  const L = (side: 'D' | 'K', account: string, cents: number, analytic = ''): EditLine => ({ side, account, analytic, amount: (cents / 100).toFixed(2).replace('.', ',') });
  if (doc === undefined || t === 'empty') return [L('D', '', 0), L('K', '', 0)].map((l) => ({ ...l, amount: '' }));
  const { base, vat, gross } = amountsOf(doc);
  const cp = doc.counterparty;
  switch (t) {
    case 'proposal':
      return doc.proposal.map((l) => L(l.side, l.account, l.cents, l.analytic ?? ''));
    case 'sale20':
      return [L('D', '411', gross, cp), L('K', '703', base), L('K', '4532', vat)];
    case 'sale0':
      return [L('D', '411', gross, cp), L('K', '703', gross)];
    case 'exp20':
      return [L('D', '', base), L('D', '4531', vat), L('K', '401', gross, cp)];
    case 'expNoCredit':
      return [L('D', '', gross), L('K', '401', gross, cp)];
    case 'reverse':
      return [L('D', '', base), L('K', '401', base, cp), L('D', '4531', Math.round(base * 0.2)), L('K', '4532', Math.round(base * 0.2))];
  }
}

function cents(amount: string): number {
  const n = Number.parseFloat(amount.replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
}

export function PostingC({ onGo }: VariantProps) {
  const { waiting } = useBooks();
  const [docId, setDocId] = useState<string>(waiting[0]?.id ?? 'none');
  const doc = waiting.find((d) => d.id === docId);
  const [template, setTemplate] = useState<Template>('proposal');
  const [lines, setLines] = useState<EditLine[]>(() => fromTemplate('proposal', waiting[0]));
  const [when, setWhen] = useState(waiting[0]?.date ?? '2026-12-18');
  const [text, setText] = useState(waiting[0]?.text ?? '');
  const real: Line[] = lines.map((l) => ({ side: l.side, account: l.account, cents: cents(l.amount), ...(l.analytic ? { analytic: l.analytic } : {}) }));
  const ok = isBalanced(real) && real.every((l) => l.account !== '' && l.cents !== 0);

  function choose(id: string): void {
    setDocId(id);
    const d = waiting.find((x) => x.id === id);
    const t = d === undefined ? 'empty' : 'proposal';
    setTemplate(t);
    setLines(fromTemplate(t, d));
    setWhen(d?.date ?? '2026-12-18');
    setText(d?.text ?? '');
  }
  function save(): void {
    if (doc !== undefined) post(doc.id, real, 'manual');
    else addManual({ date: when, document: 'Ръчна статия', text: text || 'Ръчна статия', lines: real });
    const next = waiting.find((d) => d.id !== docId);
    choose(next?.id ?? 'none');
  }
  const set = (i: number, patch: Partial<EditLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
      <Panel className="flex flex-col gap-1 lg:w-80 lg:shrink-0">
        <p className="px-1 pb-1 text-xs font-semibold tracking-label text-muted-foreground uppercase">Чакат статия</p>
        {waiting.map((d) => (
          <button key={d.id} type="button" onClick={() => choose(d.id)} className={cn('flex items-center gap-2 rounded-xl px-2 py-2 text-left text-sm hover:bg-secondary', d.id === docId && 'bg-primary-soft hover:bg-primary-soft')}>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{d.counterparty}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {KIND[d.source]} · {d.document}
              </span>
            </span>
            <Money cents={d.grossCents} className="text-xs" />
          </button>
        ))}
        <button type="button" onClick={() => choose('none')} className={cn('mt-1 flex items-center gap-2 rounded-xl px-2 py-2 text-left text-sm font-medium hover:bg-secondary', docId === 'none' && 'bg-primary-soft hover:bg-primary-soft')}>
          <Plus aria-hidden="true" className="size-4" /> Статия без документ
        </button>
      </Panel>

      <Panel className="flex min-w-0 flex-1 flex-col gap-4">
        {doc !== undefined ? <DocHead doc={doc} /> : <p className="font-semibold">Ръчна статия: банково извлечение, каса, заплати, приключване</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Дата
            <Input type="date" value={when} onChange={(e) => setWhen(e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-2">
            Шаблон
            <select
              value={template}
              onChange={(e) => {
                const t = e.target.value as Template;
                setTemplate(t);
                setLines(fromTemplate(t, doc));
              }}
              className="h-10 w-full min-w-0 rounded-md border border-input bg-background px-2 text-base hover:border-foreground md:text-sm"
            >
              {TEMPLATES.filter((t) => doc !== undefined || t.key === 'empty').map((t) => (
                <option key={t.key} value={t.key}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium sm:col-span-3">
            Описание
            <Input value={text} onChange={(e) => setText(e.target.value)} />
          </label>
        </div>

        <div className="flex flex-col gap-2">
          <div className="hidden grid-cols-[4.5rem_minmax(0,1.6fr)_minmax(0,1fr)_8rem_2.5rem] gap-2 px-1 text-xs text-muted-foreground md:grid">
            <span>Страна</span>
            <span>Сметка</span>
            <span>Аналитика</span>
            <span className="text-right">Сума, €</span>
            <span />
          </div>
          {lines.map((l, i) => (
            <div key={i} className="grid grid-cols-[4.5rem_minmax(0,1fr)_2.5rem] gap-2 rounded-2xl bg-secondary p-2 md:grid-cols-[4.5rem_minmax(0,1.6fr)_minmax(0,1fr)_8rem_2.5rem] md:bg-transparent md:p-0">
              <select value={l.side} onChange={(e) => set(i, { side: e.target.value as 'D' | 'K' })} className="h-10 rounded-md border border-input bg-background px-2 text-base md:text-sm" aria-label="Страна">
                <option value="D">Дт</option>
                <option value="K">Кт</option>
              </select>
              <AccountSelect value={l.account} onChange={(v) => set(i, { account: v })} />
              <Button type="button" variant="ghost" size="icon" aria-label="Махни реда" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="md:order-last">
                <Trash2 aria-hidden="true" />
              </Button>
              <Input value={l.analytic} placeholder="Контрагент, сметка…" onChange={(e) => set(i, { analytic: e.target.value })} className="col-span-3 md:col-span-1" aria-label="Аналитика" />
              <Input value={l.amount} inputMode="decimal" onChange={(e) => set(i, { amount: e.target.value })} placeholder="Сума, €" className="col-span-3 text-right tabular-nums md:col-span-1" aria-label="Сума" />
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setLines([...lines, { side: 'D', account: '', analytic: '', amount: '' }])}>
              <Plus aria-hidden="true" /> Ред
            </Button>
            <BalanceCheck lines={real} />
          </div>
        </div>

        {doc?.note !== undefined && <p className="text-xs text-muted-foreground">{doc.note}</p>}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {!ok && <span className="mr-auto text-xs text-destructive">Всеки ред иска сметка и сума, а дебитът трябва да е равен на кредита.</span>}
          <Button type="button" variant="outline" onClick={() => onGo('journal', { v: 'B' })}>
            Статиите
          </Button>
          <Button type="button" disabled={!ok} onClick={save}>
            <Zap aria-hidden="true" />
            Запиши статията
          </Button>
        </div>
      </Panel>
    </div>
  );
}

