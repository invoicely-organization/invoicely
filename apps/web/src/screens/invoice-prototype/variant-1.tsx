/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway. Variant 1 „Листът е формата“: the document itself is the main thing. A new invoice is the
// printed page, written in place: the number, the dates, the counterparty and the lines are fields where they will be
// printed, and the sums count as you type. An issued one is the same page, read-only, with its actions over it. The
// list is a plain register; the page is what matters.
import { useState } from 'react';
import { ArrowLeft, ChevronDown, MoreHorizontal, Plus, Trash2 } from 'lucide-react';
import { Button } from '../../components/button';
import { Card, CardContent } from '../../components/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/dropdown-menu';
import { PageHeader } from '../../components/page-header';
import { Segmented } from '../../components/segmented';
import { cn } from '../../components/utils';
import {
  KIND_NAME,
  MEANS_NAME,
  OWN_IBAN,
  actions,
  counterpartyById,
  docById,
  docsOf,
  gapsOf,
  lineNet,
  partyOf,
  problemsOf,
  supplierOf,
  totalsOf,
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
  Empty,
  GapsCard,
  NumberField,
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
  relatedText,
  signed,
  useInvoiceNav,
  PaperDocument,
} from './shared';

export function Variant1Sales({ companyId, companyName }: { readonly companyId: string; readonly companyName: string }) {
  const nav = useInvoiceNav();
  const w = useInvoiceWorld();
  const d = docById(w, nav.doc);
  if (d !== undefined && d.companyId === companyId) return d.status === 'draft' ? <DraftPage d={d} /> : <IssuedPage d={d} />;
  return <List companyId={companyId} companyName={companyName} />;
}

function List({ companyId, companyName }: { readonly companyId: string; readonly companyName: string }) {
  const nav = useInvoiceNav();
  const w = useInvoiceWorld();
  const tab = nav.filter === 'proforma' ? 'proforma' : 'invoice';
  const docs = docsOf(w, companyId).filter((d) => (tab === 'proforma' ? d.kind === 'proforma' : d.kind !== 'proforma') && d.fillsGap !== true);
  const create = (kind: 'invoice' | 'proforma'): void => nav.go({ doc: actions.newDraft(companyId, kind) });
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Фактури за продажба"
        description={companyName}
        actions={
          <>
            <Button variant="outline" onClick={() => create('proforma')}>
              Нова проформа
            </Button>
            <Button onClick={() => create('invoice')}>
              <Plus /> Нова фактура
            </Button>
          </>
        }
      />
      <Segmented
        label="Поредица"
        value={tab}
        onValueChange={(v) => nav.go({ filter: v === 'proforma' ? 'proforma' : '' })}
        options={[
          { value: 'invoice', label: 'Фактури и известия' },
          { value: 'proforma', label: 'Проформи' },
        ]}
      />
      {tab === 'invoice' && <GapsCard companyId={companyId} gaps={gapsOf(w, companyId)} compact />}
      {docs.length === 0 ? (
        <Empty title={tab === 'proforma' ? 'Още няма проформи' : 'Първата фактура на фирмата'}>
          <p className="max-w-md text-muted-foreground">Пишеш я направо върху листа, както ще се отпечата. Ако фирмата е издавала в друга програма, номерът продължава оттам („Номерация“).</p>
          <Button onClick={() => create(tab)}>{tab === 'proforma' ? 'Нова проформа' : 'Нова фактура'}</Button>
        </Empty>
      ) : (
        <Card className="py-2">
          <CardContent className="flex flex-col px-2 md:px-3">
            {docs.map((d) => {
              const t = totalsOf(d);
              const p = partyOf(w, d);
              return (
                <button key={d.id} type="button" onClick={() => nav.go({ doc: d.id })} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 rounded-xl px-3 py-3 text-left hover:bg-secondary md:grid-cols-[9rem_6rem_1fr_auto_9rem]">
                  <span className="font-mono text-sm">{d.number}</span>
                  <span className="text-sm text-muted-foreground max-md:order-3">{date(d.issueDate)}</span>
                  <span className="min-w-0 truncate font-semibold max-md:order-1 max-md:col-span-2">
                    {d.kind !== 'invoice' && d.kind !== 'proforma' && <span className="font-normal text-muted-foreground">{KIND_NAME[d.kind]} · </span>}
                    {p?.name ?? 'Без контрагент'}
                  </span>
                  <span className="max-md:order-4">
                    <DocChips d={d} />
                  </span>
                  <span className="text-right font-semibold tabular-nums max-md:order-2">{money(signed(d, t.total), d.currency)}</span>
                </button>
              );
            })}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// --- The page, written in place ---------------------------------------------------------------------------------

function DraftPage({ d }: { readonly d: Doc }) {
  const nav = useInvoiceNav();
  const w = useInvoiceWorld();
  const [tried, setTried] = useState(false);
  const [picking, setPicking] = useState(d.counterpartyId === undefined);
  const problems = problemsOf(w, d);
  const err = (field: string): string | undefined => (tried ? problems.find((p) => p.field === field)?.text : undefined);
  const cp = counterpartyById(w, d.counterpartyId);
  const related = relatedText(w, d);

  function issue(): void {
    setTried(true);
    if (problems.length === 0) actions.issue(d.id);
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <div className="sticky top-16 z-10 -mx-4 flex flex-wrap items-center gap-2 bg-canvas/95 px-4 py-2 backdrop-blur md:top-0 md:mx-0 md:px-0">
        <Button variant="ghost" size="sm" onClick={() => nav.go({ doc: '' })}>
          <ArrowLeft /> Фактури
        </Button>
        <span className="text-sm text-muted-foreground max-sm:hidden">Чернова · запазва се сама</span>
        <span className="flex-1" />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => {
            actions.removeDraft(d.id);
            nav.go({ doc: '' });
          }}
        >
          <Trash2 /> Изтрий
        </Button>
        <Button onClick={issue}>Издай</Button>
      </div>
      {tried && problems.length > 0 && (
        <Card variant="warning" className="py-3">
          <CardContent className="text-sm text-warning">Преди издаване: {problems.map((p) => p.text).join(' ')}</CardContent>
        </Card>
      )}

      <article className="flex flex-col gap-6 rounded-2xl bg-white p-4 shadow-sm ring-1 ring-border md:p-10">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <p className="font-display text-2xl font-bold tracking-tight uppercase md:text-3xl">{KIND_NAME[d.kind]}</p>
            <label className="flex items-center gap-2 font-mono text-sm">
              №
              <input aria-label="Номер" aria-invalid={err('number') !== undefined} className={cn(fieldClass, 'h-8 w-36 px-2 font-mono text-sm md:text-sm')} value={d.number} onChange={(e) => actions.update(d.id, { number: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
            </label>
            {err('number') !== undefined && <p className="text-xs text-destructive">{err('number')}</p>}
            {related !== null && <p className="text-sm text-muted-foreground">{related}</p>}
          </div>
          <div className="flex flex-col gap-1.5 text-sm sm:items-end">
            <label className="flex items-center justify-between gap-2 sm:justify-end">
              Дата
              <input type="date" className={cn(fieldClass, 'h-8 w-40 text-sm md:text-sm')} value={d.issueDate} onChange={(e) => actions.update(d.id, { issueDate: e.target.value })} />
            </label>
            {d.kind !== 'proforma' && (
              <label className="flex items-center justify-between gap-2 sm:justify-end">
                Данъчно събитие
                <input type="date" className={cn(fieldClass, 'h-8 w-40 text-sm md:text-sm')} value={d.taxDate} onChange={(e) => actions.update(d.id, { taxDate: e.target.value })} />
              </label>
            )}
          </div>
        </header>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="rounded-xl bg-secondary p-3 text-sm">
            <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">Доставчик</p>
            <p className="font-semibold">{supplierOf(d.companyId).name}</p>
            {partyLines(supplierOf(d.companyId)).map((s) => (
              <p key={s} className="text-muted-foreground">
                {s}
              </p>
            ))}
          </div>
          <div className={cn('rounded-xl p-3 text-sm', picking ? 'ring-2 ring-primary' : 'bg-secondary', err('counterparty') !== undefined && 'ring-2 ring-destructive')}>
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold tracking-label text-muted-foreground uppercase">Получател</p>
              {cp !== undefined && !picking && (
                <Button variant="link" size="inline" className="text-xs" onClick={() => setPicking(true)}>
                  Смени
                </Button>
              )}
            </div>
            {picking || cp === undefined ? (
              <div className="mt-2">
                <CounterpartyPicker d={d} compact onDone={() => setPicking(false)} />
              </div>
            ) : (
              <>
                <p className="font-semibold">{cp.name}</p>
                {partyLines(cp).map((s) => (
                  <p key={s} className="text-muted-foreground">
                    {s}
                  </p>
                ))}
              </>
            )}
          </div>
        </div>

        {(d.kind === 'credit' || d.kind === 'debit') && (
          <label className="flex flex-col gap-1 text-sm">
            Основание за известието
            <input aria-invalid={err('reason') !== undefined} className={fieldClass} placeholder="Напр. отстъпка, върната стока, грешка в цената" value={d.reason ?? ''} onChange={(e) => actions.update(d.id, { reason: e.target.value })} />
          </label>
        )}

        <div className="flex flex-col">
          <div className="hidden grid-cols-[1.5rem_1fr_5rem_5.5rem_7rem_8rem_7rem_2rem] gap-2 border-b pb-2 text-xs text-muted-foreground md:grid">
            <span>#</span>
            <span>Описание</span>
            <span className="text-right">Кол.</span>
            <span>Мярка</span>
            <span className="text-right">Цена</span>
            <span>ДДС</span>
            <span className="text-right">Стойност</span>
            <span />
          </div>
          {d.lines.map((l, i) => (
            <div key={l.id} className={cn('grid grid-cols-[1fr_1fr] gap-2 border-b py-3 md:grid-cols-[1.5rem_1fr_5rem_5.5rem_7rem_8rem_7rem_2rem] md:items-start md:py-2', err(`line-${l.id}`) !== undefined && 'bg-destructive-soft/40')}>
              <span className="pt-2.5 text-sm text-muted-foreground max-md:hidden">{i + 1}</span>
              <div className="col-span-2 flex flex-col gap-1 md:col-span-1">
                <DescriptionField d={d} l={l} />
                <SaveProductToggle d={d} l={l} />
                {err(`line-${l.id}`) !== undefined && <p className="text-xs text-destructive">{problems.filter((p) => p.field === `line-${l.id}`).map((p) => p.text).join(' ')}</p>}
              </div>
              <NumberField label="Количество" value={l.qty} onChange={(qty) => actions.updateLine(d.id, l.id, { qty: qty ?? 0 })} />
              <UnitSelect value={l.unit} onChange={(unit) => actions.updateLine(d.id, l.id, { unit })} />
              <NumberField label="Цена" placeholder="0,00" value={l.priceCents === null ? null : l.priceCents / 100} onChange={(n) => actions.updateLine(d.id, l.id, { priceCents: n === null ? null : Math.round(n * 100) })} />
              <TreatmentSelect value={l.treatment} partyKind={cp?.kind} onChange={(treatment) => actions.updateLine(d.id, l.id, { treatment })} />
              <span className="self-center text-right font-semibold tabular-nums max-md:col-span-1 max-md:text-left">{money(lineNet(l), d.currency)}</span>
              <button type="button" aria-label={`Махни ред ${String(i + 1)}`} className="justify-self-end rounded-md p-2 text-muted-foreground hover:bg-secondary" onClick={() => actions.removeLine(d.id, l.id)}>
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
          <Button variant="ghost" size="sm" className="mt-2 w-fit" onClick={() => actions.addLine(d.id)}>
            <Plus /> Ред
          </Button>
        </div>

        <div className="flex flex-col gap-6 sm:flex-row sm:justify-between">
          <div className="grid w-full max-w-sm grid-cols-[auto_1fr] items-center gap-2 text-sm">
            <span>Плащане</span>
            <select className={cn(fieldClass, 'h-8 text-sm md:text-sm')} value={d.means} onChange={(e) => actions.update(d.id, { means: e.target.value as PaymentMeans })}>
              {Object.entries(MEANS_NAME).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            {d.kind !== 'credit' && (
              <>
                <span>Падеж</span>
                <input type="date" className={cn(fieldClass, 'h-8 text-sm md:text-sm')} value={d.dueDate ?? ''} onChange={(e) => actions.update(d.id, { dueDate: e.target.value === '' ? undefined : e.target.value })} />
              </>
            )}
            <span>Валута</span>
            <select className={cn(fieldClass, 'h-8 text-sm md:text-sm')} value={d.currency} onChange={(e) => actions.update(d.id, { currency: e.target.value as Currency })}>
              <option value="EUR">EUR</option>
              <option value="USD">USD</option>
            </select>
            <span>Поръчка №</span>
            <input className={cn(fieldClass, 'h-8 text-sm md:text-sm')} placeholder="по желание" value={d.orderRef ?? ''} onChange={(e) => actions.update(d.id, { orderRef: e.target.value })} />
            {d.means === 'transfer' && <span className="col-span-2 text-xs text-muted-foreground">{OWN_IBAN}</span>}
            <textarea className="col-span-2 min-h-16 rounded-md border border-input p-2 text-sm" placeholder="Бележка върху фактурата" value={d.note ?? ''} onChange={(e) => actions.update(d.id, { note: e.target.value })} />
          </div>
          <TotalsBlock d={d} className="sm:w-80" />
        </div>
        {err('currency') !== undefined && <p className="text-sm text-destructive">{err('currency')}</p>}
      </article>
      <p className="text-center text-xs text-muted-foreground">Кодовете за е-фактурата (мярка, категория на ДДС, основание) идват сами от мярката и ставката на всеки ред.</p>
    </div>
  );
}

// --- The same page, issued --------------------------------------------------------------------------------------

function IssuedPage({ d }: { readonly d: Doc }) {
  const nav = useInvoiceNav();
  const w = useInvoiceWorld();
  const [voiding, setVoiding] = useState(false);
  const notes = w.docs.filter((x) => x.relatedId === d.id);
  const open = (docId: string | undefined): void => nav.go({ doc: docId ?? '' });
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4">
      <div className="sticky top-16 z-10 -mx-4 flex flex-wrap items-center gap-2 bg-canvas/95 px-4 py-2 backdrop-blur md:top-0 md:mx-0 md:px-0">
        <Button variant="ghost" size="sm" onClick={() => nav.go({ doc: '' })}>
          <ArrowLeft /> Фактури
        </Button>
        <DocChips d={d} kind />
        <span className="flex-1" />
        {d.status === 'issued' && (
          <>
            <DownloadButtons d={d} />
            <Button size="sm" variant={d.paid ? 'secondary' : 'default'} onClick={() => actions.setPaid(d.id, !d.paid)}>
              {d.paid ? 'Платена ✓' : 'Отбележи платена'}
            </Button>
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" aria-label="Още">
                  <MoreHorizontal /> <ChevronDown className="max-sm:hidden" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {d.kind === 'proforma' ? (
                  <DropdownMenuItem onSelect={() => open(actions.invoiceFromProforma(d.id))}>Фактура по проформата</DropdownMenuItem>
                ) : (
                  d.kind === 'invoice' && (
                    <>
                      <DropdownMenuItem onSelect={() => open(actions.noteFor(d.id, 'credit'))}>Кредитно известие</DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => open(actions.noteFor(d.id, 'debit'))}>Дебитно известие</DropdownMenuItem>
                    </>
                  )
                )}
                <DropdownMenuItem className="text-destructive" onSelect={() => setVoiding(true)}>
                  Анулирай
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )}
      </div>
      {voiding && <VoidForm d={d} onDone={() => setVoiding(false)} />}
      <PaperDocument d={d} className="md:p-10" />
      {d.paidOn !== undefined && d.paid && <p className="text-center text-sm text-muted-foreground">Платена на {date(d.paidOn)}.</p>}
      {notes.length > 0 && (
        <Card>
          <CardContent className="flex flex-col gap-1">
            <p className="text-sm font-semibold">Свързани документи</p>
            {notes.map((n) => (
              <button key={n.id} type="button" className="flex justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary" onClick={() => open(n.id)}>
                <span>{docTitle(n)}</span>
                <span className="tabular-nums">{money(signed(n, totalsOf(n).total), n.currency)}</span>
              </button>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
