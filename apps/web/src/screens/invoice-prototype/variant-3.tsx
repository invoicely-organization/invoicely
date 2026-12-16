/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway. Variant 3 „Регистърът е главен“: the list of documents is the main thing and never leaves the
// screen. Months with their sums, the gaps of the numbering as rows in their place, „Платена“ right in the row. A
// document opens in a panel beside the list (on a phone over it): a draft as a short form, an issued one as its
// summary and actions, the printed page on demand. For the accountant who goes through many invoices.
import { Fragment, useState } from 'react';
import { Check, FileText, Plus, Search, Trash2, X } from 'lucide-react';
import { Button } from '../../components/button';
import { FilterChip } from '../../components/filter-chip';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../components/sheet';
import { cn } from '../../components/utils';
import { unitShortName } from '../../helpers/units';
import {
  KIND_NAME,
  MEANS_NAME,
  actions,
  counterpartyById,
  docById,
  docsOf,
  gapsOf,
  isOverdue,
  lineNet,
  partyOf,
  problemsOf,
  totalsOf,
  treatmentById,
  useInvoiceWorld,
  type Currency,
  type Doc,
  type PaymentMeans,
} from './invoice-store';
import {
  CounterpartyPicker,
  DescriptionField,
  DocChips,
  DownloadButtons,
  NumberField,
  PaperDocument,
  SaveProductToggle,
  TotalsBlock,
  TreatmentSelect,
  UnitSelect,
  VoidForm,
  date,
  docTitle,
  fieldClass,
  money,
  partyLines,
  qtyText,
  relatedText,
  shortNumber,
  signed,
  useInvoiceNav,
} from './shared';

const MONTHS = ['януари', 'февруари', 'март', 'април', 'май', 'юни', 'юли', 'август', 'септември', 'октомври', 'ноември', 'декември'];
const monthName = (ym: string): string => `${MONTHS[Number(ym.slice(5, 7)) - 1] ?? ''} ${ym.slice(0, 4)}`;

type Kinds = '' | 'invoice' | 'notes' | 'proforma';
type States = '' | 'unpaid' | 'draft' | 'voided';

export function Variant3Sales({ companyId, companyName }: { readonly companyId: string; readonly companyName: string }) {
  const nav = useInvoiceNav();
  const w = useInvoiceWorld();
  const [q, setQ] = useState('');
  const [kinds, setKinds] = useState<Kinds>('');
  const [states, setStates] = useState<States>('');
  const open = docById(w, nav.doc);
  const selected = open !== undefined && open.companyId === companyId ? open : undefined;
  const gaps = gapsOf(w, companyId);

  const s = q.trim().toLowerCase();
  const docs = docsOf(w, companyId).filter((d) => {
    const p = partyOf(w, d);
    if (s !== '' && !(p?.name.toLowerCase().includes(s) ?? false) && !d.number.includes(s) && !shortNumber(d.number).startsWith(s)) return false;
    if (kinds === 'invoice' && d.kind !== 'invoice') return false;
    if (kinds === 'notes' && d.kind !== 'credit' && d.kind !== 'debit') return false;
    if (kinds === 'proforma' && d.kind !== 'proforma') return false;
    if (states === 'unpaid' && !(d.status === 'issued' && !d.paid)) return false;
    if (states === 'draft' && d.status !== 'draft') return false;
    if (states === 'voided' && d.status !== 'voided') return false;
    return true;
  });
  // Gaps are rows too, where their number would be, unless a filter hides the plain invoices.
  const showGaps = s === '' && (kinds === '' || kinds === 'invoice') && states === '';
  type Row = { kind: 'doc'; d: Doc } | { kind: 'gap'; number: string };
  const rows: Row[] = docs.map((d) => ({ kind: 'doc', d }));
  if (showGaps) {
    for (const g of gaps) {
      const at = rows.findIndex((r) => r.kind === 'doc' && r.d.kind !== 'proforma' && r.d.number < g);
      rows.splice(at === -1 ? rows.length : at, 0, { kind: 'gap', number: g });
    }
  }
  const monthOf = (r: Row, i: number): string => (r.kind === 'doc' ? r.d.issueDate.slice(0, 7) : (rows.slice(i + 1).find((x) => x.kind === 'doc') as { d: Doc } | undefined)?.d.issueDate.slice(0, 7) ?? '');
  const monthSum = (ym: string): number => docs.filter((d) => d.issueDate.startsWith(ym) && d.status === 'issued' && d.kind !== 'proforma').reduce((sum, d) => sum + signed(d, totalsOf(d).totalEur ?? 0), 0);

  const create = (kind: 'invoice' | 'proforma'): void => nav.go({ doc: actions.newDraft(companyId, kind) });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-display font-bold tracking-tight">Фактури за продажба</h1>
          <p className="text-muted-foreground">{companyName}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => create('proforma')}>
            Проформа
          </Button>
          <Button onClick={() => create('invoice')}>
            <Plus /> Фактура
          </Button>
        </div>
      </div>

      <div className="flex gap-4">
        <section className={cn('flex min-w-0 flex-1 flex-col gap-3', selected !== undefined && 'max-xl:hidden')}>
          <div className="flex flex-col gap-2 rounded-2xl bg-card p-3">
            <div className="relative">
              <Search className="pointer-events-none absolute top-3 left-3 size-4 text-muted-foreground" />
              <input className={cn(fieldClass, 'pl-9')} placeholder="Номер или контрагент" value={q} onChange={(e) => setQ(e.target.value)} />
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['invoice', 'Фактури'],
                  ['notes', 'Известия'],
                  ['proforma', 'Проформи'],
                ] as const
              ).map(([k, label]) => (
                <FilterChip key={k} pressed={kinds === k} onClick={() => setKinds(kinds === k ? '' : k)}>
                  {label}
                </FilterChip>
              ))}
              <span className="mx-1 w-px bg-border" />
              {(
                [
                  ['unpaid', 'Неплатени'],
                  ['draft', 'Чернови'],
                  ['voided', 'Анулирани'],
                ] as const
              ).map(([k, label]) => (
                <FilterChip key={k} pressed={states === k} onClick={() => setStates(states === k ? '' : k)}>
                  {label}
                </FilterChip>
              ))}
            </div>
          </div>

          {rows.length === 0 ? (
            <div className="rounded-2xl border-2 border-dashed p-10 text-center text-muted-foreground">
              {docsOf(w, companyId).length === 0 ? (
                <div className="flex flex-col items-center gap-3">
                  <p className="font-display text-xl font-bold text-foreground">Още няма документи</p>
                  <p className="max-w-md">Първата фактура се отваря в панел до списъка. Номерът продължава от „Номерация“, ако фирмата е издавала другаде.</p>
                  <Button onClick={() => create('invoice')}>Нова фактура</Button>
                </div>
              ) : (
                'Няма документи с тези филтри.'
              )}
            </div>
          ) : (
            <div className="overflow-hidden rounded-2xl bg-card">
              <div className="relative overflow-x-auto">
                <table className="w-full text-sm md:min-w-[40rem]">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-4 py-2.5 font-medium max-md:px-3">№</th>
                      <th className="py-2.5 pr-3 font-medium max-md:hidden">Дата</th>
                      <th className="py-2.5 pr-3 font-medium">Контрагент</th>
                      <th className="py-2.5 pr-3 font-medium max-md:hidden">Състояние</th>
                      <th className="py-2.5 pr-3 text-right font-medium">Сума</th>
                      <th className="px-4 py-2.5 max-md:hidden" />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const ym = monthOf(r, i);
                      const head = i === 0 || monthOf(rows[i - 1] as Row, i - 1) !== ym;
                      return (
                        <Fragment key={r.kind === 'doc' ? r.d.id : `gap-${r.number}`}>
                          {head && ym !== '' && (
                            <tr className="bg-secondary">
                              <td colSpan={6} className="px-4 py-1.5 text-xs font-semibold text-muted-foreground max-md:px-3">
                                <span className="flex justify-between gap-3">
                                  <span className="tracking-label uppercase">{monthName(ym)}</span>
                                  <span className="tabular-nums">издадени {money(monthSum(ym))}</span>
                                </span>
                              </td>
                            </tr>
                          )}
                          {r.kind === 'gap' ? (
                            <tr className="border-b bg-warning-soft/60">
                              <td className="px-4 py-2 font-mono text-warning max-md:px-3">{shortNumber(r.number)}</td>
                              <td colSpan={5} className="py-2 pr-3 text-warning md:pr-4">
                                <span className="flex flex-wrap items-center justify-between gap-2">
                                  Пропуск: никой документ не носи този номер
                                  <Button size="sm" variant="outline" onClick={() => actions.voidNumber(companyId, r.number)}>
                                    Анулирай номера
                                  </Button>
                                </span>
                              </td>
                            </tr>
                          ) : (
                            <DocRow d={r.d} active={selected?.id === r.d.id} onOpen={() => nav.go({ doc: r.d.id })} />
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>

        {selected !== undefined && (
          <aside className="flex w-full min-w-0 flex-col xl:sticky xl:top-8 xl:max-h-[calc(100vh-4rem)] xl:w-[34rem] xl:shrink-0 xl:overflow-y-auto">
            <Panel d={selected} onClose={() => nav.go({ doc: '' })} />
          </aside>
        )}
      </div>
    </div>
  );
}

function DocRow({ d, active, onOpen }: { readonly d: Doc; readonly active: boolean; readonly onOpen: () => void }) {
  const w = useInvoiceWorld();
  const t = totalsOf(d);
  const p = partyOf(w, d);
  return (
    <tr className={cn('cursor-pointer border-b last:border-0 hover:bg-secondary', active && 'bg-primary-soft hover:bg-primary-soft', d.status === 'voided' && 'text-muted-foreground')} onClick={onOpen}>
      <td className="px-4 py-2.5 font-mono max-md:px-3">
        {shortNumber(d.number)}
        {d.kind !== 'invoice' && <span className="ml-1.5 font-sans text-xs text-muted-foreground">{d.kind === 'credit' ? 'КИ' : d.kind === 'debit' ? 'ДИ' : 'ПФ'}</span>}
      </td>
      <td className="py-2.5 pr-3 whitespace-nowrap max-md:hidden">{date(d.issueDate)}</td>
      <td className="max-w-56 py-2.5 pr-3 font-medium max-md:max-w-36">
        <span className="block truncate">{p?.name ?? '—'}</span>
        <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-normal text-muted-foreground md:hidden">
          {date(d.issueDate)} <DocChips d={d} />
        </span>
      </td>
      <td className="py-2.5 pr-3 max-md:hidden">
        <DocChips d={d} />
      </td>
      <td className={cn('py-2.5 pr-3 text-right font-semibold whitespace-nowrap tabular-nums', d.status === 'voided' && 'line-through')}>{money(signed(d, t.total), d.currency)}</td>
      <td className="px-4 py-2.5 text-right max-md:hidden">
        {d.status === 'issued' && !d.paid && (
          <Button
            size="sm"
            variant={isOverdue(d) ? 'default' : 'outline'}
            onClick={(e) => {
              e.stopPropagation();
              actions.setPaid(d.id, true);
            }}
          >
            <Check /> Платена
          </Button>
        )}
      </td>
    </tr>
  );
}

// --- The panel --------------------------------------------------------------------------------------------------

function Panel({ d, onClose }: { readonly d: Doc; readonly onClose: () => void }) {
  const w = useInvoiceWorld();
  const related = relatedText(w, d);
  return (
    <div className="flex flex-col gap-4 rounded-2xl bg-card p-4 md:p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">{d.status === 'draft' ? `Чернова · ${KIND_NAME[d.kind]}` : KIND_NAME[d.kind]}</p>
          <p className="font-mono text-lg font-bold">{d.number}</p>
          {related !== null && <p className="text-sm text-muted-foreground">{related}</p>}
        </div>
        <button type="button" aria-label="Затвори" className="rounded-full bg-secondary p-2 hover:bg-chip" onClick={onClose}>
          <X className="size-4" />
        </button>
      </div>
      {d.status === 'draft' ? <DraftForm d={d} onClose={onClose} /> : <IssuedSummary d={d} />}
    </div>
  );
}

function DraftForm({ d, onClose }: { readonly d: Doc; readonly onClose: () => void }) {
  const w = useInvoiceWorld();
  const cp = counterpartyById(w, d.counterpartyId);
  const [picking, setPicking] = useState(cp === undefined);
  const [more, setMore] = useState(false);
  const problems = problemsOf(w, d);
  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Контрагент</p>
        {picking || cp === undefined ? (
          <CounterpartyPicker d={d} compact onDone={() => setPicking(false)} />
        ) : (
          <button type="button" className="flex flex-col rounded-xl bg-secondary p-3 text-left hover:bg-chip" onClick={() => setPicking(true)}>
            <span className="font-semibold">{cp.name}</span>
            <span className="text-xs text-muted-foreground">{partyLines(cp).join(' · ')}</span>
          </button>
        )}
      </div>
      {(d.kind === 'credit' || d.kind === 'debit') && (
        <input className={fieldClass} placeholder="Основание за известието" value={d.reason ?? ''} onChange={(e) => actions.update(d.id, { reason: e.target.value })} />
      )}
      <div className="flex flex-col gap-2">
        <p className="text-sm font-semibold">Редове</p>
        {d.lines.map((l) => (
          <div key={l.id} className="flex flex-col gap-2 border-b pb-3">
            <div className="flex gap-2">
              <DescriptionField d={d} l={l} className="flex-1" />
              <button type="button" aria-label="Махни реда" className="rounded-md p-2 text-muted-foreground hover:bg-secondary" onClick={() => actions.removeLine(d.id, l.id)}>
                <Trash2 className="size-4" />
              </button>
            </div>
            <div className="grid grid-cols-[4.5rem_4.5rem_1fr_1fr] gap-2">
              <NumberField label="Количество" value={l.qty} onChange={(qty) => actions.updateLine(d.id, l.id, { qty: qty ?? 0 })} />
              <UnitSelect value={l.unit} onChange={(unit) => actions.updateLine(d.id, l.id, { unit })} />
              <NumberField label="Цена" placeholder="Цена" value={l.priceCents === null ? null : l.priceCents / 100} onChange={(n) => actions.updateLine(d.id, l.id, { priceCents: n === null ? null : Math.round(n * 100) })} />
              <TreatmentSelect value={l.treatment} partyKind={cp?.kind} onChange={(treatment) => actions.updateLine(d.id, l.id, { treatment })} />
            </div>
            <div className="flex items-center justify-between">
              <SaveProductToggle d={d} l={l} />
              <span className="ml-auto text-sm font-semibold tabular-nums">{money(lineNet(l), d.currency)}</span>
            </div>
          </div>
        ))}
        <Button variant="ghost" size="sm" className="w-fit" onClick={() => actions.addLine(d.id)}>
          <Plus /> Ред
        </Button>
      </div>
      <button type="button" className="flex flex-wrap gap-x-3 gap-y-1 rounded-xl bg-secondary px-3 py-2 text-left text-sm hover:bg-chip" onClick={() => setMore(!more)}>
        <span>Дата {date(d.issueDate)}</span>
        <span>· {MEANS_NAME[d.means]}</span>
        {d.dueDate !== undefined && <span>· падеж {date(d.dueDate)}</span>}
        <span>· {d.currency}</span>
        <span className="ml-auto font-semibold">{more ? 'Скрий' : 'Промени'}</span>
      </button>
      {more && (
        <div className="grid grid-cols-2 gap-2 text-sm">
          <label className="flex flex-col gap-1">
            Дата на издаване
            <input type="date" className={fieldClass} value={d.issueDate} onChange={(e) => actions.update(d.id, { issueDate: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            Данъчно събитие
            <input type="date" className={fieldClass} value={d.taxDate} onChange={(e) => actions.update(d.id, { taxDate: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            Плащане
            <select className={fieldClass} value={d.means} onChange={(e) => actions.update(d.id, { means: e.target.value as PaymentMeans })}>
              {Object.entries(MEANS_NAME).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            Падеж
            <input type="date" className={fieldClass} value={d.dueDate ?? ''} onChange={(e) => actions.update(d.id, { dueDate: e.target.value === '' ? undefined : e.target.value })} />
          </label>
          <label className="flex flex-col gap-1">
            Валута
            <select className={fieldClass} value={d.currency} onChange={(e) => actions.update(d.id, { currency: e.target.value as Currency })}>
              <option value="EUR">EUR</option>
              <option value="USD">USD</option>
            </select>
          </label>
          <label className="flex flex-col gap-1">
            №
            <input className={cn(fieldClass, 'font-mono')} value={d.number} onChange={(e) => actions.update(d.id, { number: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
          </label>
          <label className="col-span-2 flex flex-col gap-1">
            Поръчка № (за е-фактурата)
            <input className={fieldClass} value={d.orderRef ?? ''} onChange={(e) => actions.update(d.id, { orderRef: e.target.value })} />
          </label>
        </div>
      )}
      <TotalsBlock d={d} />
      {problems.length > 0 && <p className="text-sm text-warning">Остава: {problems.map((p) => p.text).join(' ')}</p>}
      <div className="flex gap-2">
        <Button className="flex-1" disabled={problems.length > 0} onClick={() => actions.issue(d.id)}>
          Издай
        </Button>
        <Button
          variant="ghost"
          onClick={() => {
            actions.removeDraft(d.id);
            onClose();
          }}
        >
          <Trash2 /> Изтрий
        </Button>
      </div>
    </>
  );
}

function IssuedSummary({ d }: { readonly d: Doc }) {
  const nav = useInvoiceNav();
  const w = useInvoiceWorld();
  const [paper, setPaper] = useState(false);
  const [voiding, setVoiding] = useState(false);
  const p = partyOf(w, d);
  const linked = w.docs.filter((x) => x.relatedId === d.id);
  const open = (docId: string | undefined): void => nav.go({ doc: docId ?? '' });
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <DocChips d={d} />
        <span className="text-sm text-muted-foreground">
          {date(d.issueDate)}
          {d.status === 'issued' && !d.paid && d.dueDate !== undefined && ` · падеж ${date(d.dueDate)}`}
          {d.paid && d.paidOn !== undefined && ` · платена ${date(d.paidOn)}`}
        </span>
      </div>
      {d.status === 'issued' && (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={d.paid ? 'secondary' : 'default'} onClick={() => actions.setPaid(d.id, !d.paid)}>
            {d.paid ? 'Неплатена' : 'Платена'}
          </Button>
          <DownloadButtons d={d} />
          {d.kind === 'invoice' && (
            <>
              <Button size="sm" variant="outline" onClick={() => open(actions.noteFor(d.id, 'credit'))}>
                КИ
              </Button>
              <Button size="sm" variant="outline" onClick={() => open(actions.noteFor(d.id, 'debit'))}>
                ДИ
              </Button>
            </>
          )}
          {d.kind === 'proforma' && (
            <Button size="sm" variant="outline" onClick={() => open(actions.invoiceFromProforma(d.id))}>
              Фактура по нея
            </Button>
          )}
          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setVoiding(true)}>
            Анулирай
          </Button>
        </div>
      )}
      {voiding && <VoidForm d={d} onDone={() => setVoiding(false)} />}
      <div className="rounded-xl bg-secondary p-3 text-sm">
        <p className="font-semibold">{p?.name}</p>
        {p !== undefined && <p className="text-muted-foreground">{partyLines(p).join(' · ')}</p>}
      </div>
      <div className="flex flex-col divide-y text-sm">
        {d.lines.map((l) => (
          <div key={l.id} className="flex justify-between gap-3 py-2">
            <span className="min-w-0">
              {l.description}
              <span className="block text-xs text-muted-foreground">
                {qtyText(l.qty)} {unitShortName(l.unit)} × {l.priceCents === null ? '—' : money(l.priceCents, d.currency)} · {treatmentById(l.treatment).short}
              </span>
            </span>
            <span className="shrink-0 tabular-nums">{money(lineNet(l), d.currency)}</span>
          </div>
        ))}
      </div>
      <TotalsBlock d={d} />
      {d.reason !== undefined && d.reason !== '' && <p className="text-sm text-muted-foreground">{d.status === 'voided' ? 'Причина за анулиране' : 'Основание'}: {d.reason}</p>}
      {linked.length > 0 && (
        <div className="flex flex-col gap-1">
          <p className="text-sm font-semibold">Свързани</p>
          {linked.map((n) => (
            <button key={n.id} type="button" className="flex justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary" onClick={() => open(n.id)}>
              <span>{docTitle(n)}</span>
              <DocChips d={n} />
            </button>
          ))}
        </div>
      )}
      <Button variant="outline" onClick={() => setPaper(true)}>
        <FileText /> Покажи документа
      </Button>
      <Sheet open={paper} onOpenChange={setPaper}>
        <SheetContent className="!w-full !max-w-[min(100vw,80rem)] bg-muted max-md:rounded-none max-md:p-3 lg:p-8">
          <SheetHeader>
            <SheetTitle>{docTitle(d)}</SheetTitle>
            <SheetDescription>Така изглежда документът, който получава {p?.name ?? 'контрагентът'}.</SheetDescription>
          </SheetHeader>
          {d.status === 'issued' && (
            <div className="flex flex-wrap gap-2">
              <DownloadButtons d={d} />
            </div>
          )}
          <PaperDocument d={d} className="mx-auto w-full max-w-5xl gap-8 text-base md:aspect-[210/297] md:p-16" />
        </SheetContent>
      </Sheet>
    </>
  );
}
