/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway. Variant 2 „Форма и преглед“: the form is the main thing, in numbered steps (кому → какво →
// кога и как се плаща → номер и е-фактура), and beside it a live preview of the page with the sums, what is still
// missing and „Издай“. On a phone the preview is a bar at the bottom with the sum, opened as a panel. The list starts
// with what asks for action: unpaid, overdue, drafts.
import { useState, type ReactNode } from 'react';
import { Eye, Plus, Trash2 } from 'lucide-react';
import { Badge } from '../../components/badge';
import { Button } from '../../components/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../components/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/dropdown-menu';
import { FilterChip } from '../../components/filter-chip';
import { KpiTile, KpiTiles } from '../../components/kpi-tile';
import { PageHeader } from '../../components/page-header';
import { Sheet, SheetContent, SheetTitle } from '../../components/sheet';
import { cn } from '../../components/utils';
import {
  KIND_NAME,
  MEANS_NAME,
  PARTY_KIND_NAME,
  TODAY,
  actions,
  bnbRate,
  counterpartyById,
  docById,
  docsOf,
  gapsOf,
  isOverdue,
  lineNet,

  partyOf,
  problemsOf,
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
  EInvoiceChecks,
  Empty,
  GapsCard,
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
  relatedText,
  signed,
  useInvoiceNav,
} from './shared';

export function Variant2Sales({ companyId, companyName }: { readonly companyId: string; readonly companyName: string }) {
  const nav = useInvoiceNav();
  const w = useInvoiceWorld();
  const d = docById(w, nav.doc);
  if (d !== undefined && d.companyId === companyId) return d.status === 'draft' ? <Editor d={d} /> : <Issued d={d} />;
  return <List companyId={companyId} companyName={companyName} />;
}

const NEW_TITLE = { invoice: 'Нова фактура', proforma: 'Нова проформа', credit: 'Ново кредитно известие', debit: 'Ново дебитно известие' } as const;

type Filter = '' | 'unpaid' | 'overdue' | 'draft' | 'month' | 'proforma' | 'notes';

function List({ companyId, companyName }: { readonly companyId: string; readonly companyName: string }) {
  const nav = useInvoiceNav();
  const w = useInvoiceWorld();
  const filter = nav.filter as Filter;
  const all = docsOf(w, companyId).filter((d) => d.fillsGap !== true);
  const tax = all.filter((d) => d.kind !== 'proforma');
  const unpaid = tax.filter((d) => d.status === 'issued' && !d.paid);
  const overdue = unpaid.filter(isOverdue);
  const drafts = all.filter((d) => d.status === 'draft');
  const month = tax.filter((d) => d.status === 'issued' && d.issueDate.startsWith(TODAY.slice(0, 7)));
  const sumEur = (ds: readonly Doc[]): number => ds.reduce((s, d) => s + signed(d, totalsOf(d).totalEur ?? 0), 0);
  const shown =
    filter === 'unpaid' ? unpaid : filter === 'overdue' ? overdue : filter === 'draft' ? drafts : filter === 'month' ? month : filter === 'proforma' ? all.filter((d) => d.kind === 'proforma') : filter === 'notes' ? all.filter((d) => d.kind === 'credit' || d.kind === 'debit') : all;
  const toggle = (f: Filter): void => nav.go({ filter: filter === f ? '' : f });
  const create = (kind: 'invoice' | 'proforma'): void => nav.go({ doc: actions.newDraft(companyId, kind) });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Фактури за продажба"
        description={companyName}
        actions={
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button>
                <Plus /> Нов документ
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => create('invoice')}>Фактура</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => create('proforma')}>Проформа</DropdownMenuItem>
              <p className="max-w-56 px-2 py-1.5 text-xs text-muted-foreground">Кредитно и дебитно известие се правят от издадена фактура.</p>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
      {all.length === 0 ? (
        <Empty title="Първата фактура на фирмата">
          <p className="max-w-md text-muted-foreground">Попълваш я на стъпки, а до формата виждаш как ще изглежда. Номерът продължава от „Номерация“, ако фирмата е издавала другаде.</p>
          <Button onClick={() => create('invoice')}>Нова фактура</Button>
        </Empty>
      ) : (
        <>
          <KpiTiles className="max-md:grid-cols-2">
            <KpiTile label="Неплатени" value={<span className="max-md:text-2xl">{money(sumEur(unpaid))}</span>} description={`${String(unpaid.length)} документа`} onClick={() => toggle('unpaid')} pressed={filter === 'unpaid'} />
            <KpiTile label="Просрочени" value={<span className="max-md:text-2xl">{money(sumEur(overdue))}</span>} description={`${String(overdue.length)} документа`} onClick={() => toggle('overdue')} pressed={filter === 'overdue'} />
            <KpiTile label="Чернови" value={<span className="max-md:text-2xl">{String(drafts.length)}</span>} description="не са издадени" onClick={() => toggle('draft')} pressed={filter === 'draft'} />
            <KpiTile label="Издадени през декември" value={<span className="max-md:text-2xl">{money(sumEur(month))}</span>} description={`${String(month.length)} документа`} onClick={() => toggle('month')} pressed={filter === 'month'} />
          </KpiTiles>
          <GapsCard companyId={companyId} gaps={gapsOf(w, companyId)} compact />
          <div className="flex flex-wrap gap-2">
            <FilterChip pressed={filter === 'notes'} onClick={() => toggle('notes')}>
              Известия
            </FilterChip>
            <FilterChip pressed={filter === 'proforma'} onClick={() => toggle('proforma')}>
              Проформи
            </FilterChip>
          </div>
          <div className="flex flex-col gap-2">
            {shown.map((d) => {
              const p = partyOf(w, d);
              const t = totalsOf(d);
              return (
                <button key={d.id} type="button" onClick={() => nav.go({ doc: d.id })} className="flex flex-col gap-2 rounded-2xl bg-card p-4 text-left hover:ring-2 hover:ring-border sm:flex-row sm:items-center sm:justify-between">
                  <span className="flex min-w-0 flex-col gap-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{p?.name ?? 'Без контрагент'}</span>
                      <DocChips d={d} kind />
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {KIND_NAME[d.kind]} № {d.number} · {date(d.issueDate)}
                      {d.status === 'issued' && !d.paid && d.dueDate !== undefined && ` · падеж ${date(d.dueDate)}`}
                    </span>
                  </span>
                  <span className="flex flex-col sm:items-end">
                    <span className="text-lg font-bold tabular-nums">{money(signed(d, t.total), d.currency)}</span>
                    {d.currency !== 'EUR' && t.totalEur !== null && <span className="text-xs text-muted-foreground tabular-nums">{money(signed(d, t.totalEur))}</span>}
                  </span>
                </button>
              );
            })}
            {shown.length === 0 && <p className="py-6 text-center text-muted-foreground">Няма документи с този филтър.</p>}
          </div>
        </>
      )}
    </div>
  );
}

// --- The form ---------------------------------------------------------------------------------------------------

function Step({ n, title, done, children, aside }: { readonly n: number; readonly title: string; readonly done?: boolean; readonly children: ReactNode; readonly aside?: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center gap-3">
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full text-sm font-bold', done === true ? 'bg-success text-success-foreground' : 'bg-inverse text-inverse-foreground')}>{n}</span>
        <CardTitle className="flex-1 text-lg">{title}</CardTitle>
        {aside}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

function Labeled({ label, children, className }: { readonly label: string; readonly children: ReactNode; readonly className?: string }) {
  return (
    <label className={cn('flex flex-col gap-1.5 text-sm font-medium', className)}>
      {label}
      {children}
    </label>
  );
}

function Editor({ d }: { readonly d: Doc }) {
  const nav = useInvoiceNav();
  const w = useInvoiceWorld();
  const [changing, setChanging] = useState(false);
  const [preview, setPreview] = useState(false);
  const cp = counterpartyById(w, d.counterpartyId);
  const problems = problemsOf(w, d);
  const t = totalsOf(d);
  const related = relatedText(w, d);
  const rate = bnbRate(d.currency, d.taxDate);

  const side = (
    <div className="flex flex-col gap-4">
      <div className="origin-top overflow-hidden rounded-2xl">
        <div className="pointer-events-none h-[19rem] overflow-hidden [mask-image:linear-gradient(black_75%,transparent)]">
          <PaperDocument d={d} className="origin-top-left scale-[0.62] [width:161%]" />
        </div>
      </div>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <TotalsBlock d={d} />
          {problems.length > 0 ? (
            <div className="flex flex-col gap-1 rounded-xl bg-warning-soft p-3 text-sm text-warning">
              <p className="font-semibold">Остава преди издаване</p>
              {problems.map((p) => (
                <p key={p.text}>· {p.text}</p>
              ))}
            </div>
          ) : (
            <p className="rounded-xl bg-success-soft p-3 text-sm text-success">Готова за издаване и за е-фактура.</p>
          )}
          <Button size="lg" disabled={problems.length > 0} onClick={() => actions.issue(d.id)}>
            Издай {KIND_NAME[d.kind].toLowerCase()}
          </Button>
        </CardContent>
      </Card>
    </div>
  );

  return (
    <div className="flex flex-col gap-6 pb-20 lg:pb-0">
      <PageHeader
        back={
          <button type="button" onClick={() => nav.go({ doc: '' })}>
            Фактури за продажба
          </button>
        }
        title={NEW_TITLE[d.kind]}
        description={related ?? 'Чернова · запазва се сама'}
        actions={
          <Button
            variant="ghost"
            onClick={() => {
              actions.removeDraft(d.id);
              nav.go({ doc: '' });
            }}
          >
            <Trash2 /> Изтрий черновата
          </Button>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="flex min-w-0 flex-col gap-4">
          <Step n={1} title="Кому" done={cp !== undefined} aside={cp !== undefined && !changing ? <Button variant="link" size="inline" onClick={() => setChanging(true)}>Смени</Button> : undefined}>
            {cp === undefined || changing ? (
              <CounterpartyPicker d={d} onDone={() => setChanging(false)} />
            ) : (
              <div className="flex flex-col gap-1">
                <p className="text-lg font-semibold">{cp.name}</p>
                {partyLines(cp).map((s) => (
                  <p key={s} className="text-sm text-muted-foreground">
                    {s}
                  </p>
                ))}
                <span className="mt-1 flex flex-wrap gap-2">
                  <Badge variant="outline">{PARTY_KIND_NAME[cp.kind]}</Badge>
                  {cp.checkedIn !== undefined && <Badge variant="secondary">проверен в {cp.checkedIn}</Badge>}
                </span>
                {cp.kind !== 'bg' && cp.kind !== 'person' && <p className="mt-2 text-sm text-muted-foreground">Редовете започват без ДДС, с основанието за {cp.kind === 'eu' ? 'фирма от ЕС' : 'продажба извън ЕС'}. Сменя се на всеки ред.</p>}
              </div>
            )}
          </Step>

          {(d.kind === 'credit' || d.kind === 'debit') && (
            <Step n={2} title="Защо" done={(d.reason ?? '') !== ''}>
              <Labeled label="Основание за известието">
                <input className={fieldClass} placeholder="Напр. отстъпка, върната стока, грешка в цената" value={d.reason ?? ''} onChange={(e) => actions.update(d.id, { reason: e.target.value })} />
              </Labeled>
              {d.kind === 'credit' && <p className="text-sm text-muted-foreground">Редовете са копирани от фактурата: остави само това, което се намалява.</p>}
            </Step>
          )}

          <Step n={d.kind === 'credit' || d.kind === 'debit' ? 3 : 2} title="Какво" done={d.lines.length > 0 && d.lines.every((l) => l.description !== '' && l.priceCents !== null)}>
            {d.lines.map((l, i) => (
              <div key={l.id} className="flex flex-col gap-3 rounded-xl bg-secondary p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground">Ред {i + 1}</span>
                  <button type="button" aria-label={`Махни ред ${String(i + 1)}`} className="rounded-md p-1 text-muted-foreground hover:bg-chip" onClick={() => actions.removeLine(d.id, l.id)}>
                    <Trash2 className="size-4" />
                  </button>
                </div>
                <DescriptionField d={d} l={l} placeholder="Започни да пишеш: продуктите излизат като предложения" />
                <SaveProductToggle d={d} l={l} />
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <Labeled label="Количество">
                    <NumberField label="Количество" value={l.qty} onChange={(qty) => actions.updateLine(d.id, l.id, { qty: qty ?? 0 })} />
                  </Labeled>
                  <Labeled label="Мярка">
                    <UnitSelect value={l.unit} onChange={(unit) => actions.updateLine(d.id, l.id, { unit })} />
                  </Labeled>
                  <Labeled label={`Цена (${d.currency})`}>
                    <NumberField label="Цена" placeholder="0,00" value={l.priceCents === null ? null : l.priceCents / 100} onChange={(n) => actions.updateLine(d.id, l.id, { priceCents: n === null ? null : Math.round(n * 100) })} />
                  </Labeled>
                  <Labeled label="ДДС">
                    <TreatmentSelect value={l.treatment} partyKind={cp?.kind} onChange={(treatment) => actions.updateLine(d.id, l.id, { treatment })} />
                  </Labeled>
                </div>
                <p className="text-right text-sm">
                  Стойност <span className="font-semibold tabular-nums">{money(lineNet(l), d.currency)}</span>
                </p>
              </div>
            ))}
            <Button variant="outline" className="w-fit" onClick={() => actions.addLine(d.id)}>
              <Plus /> Още ред
            </Button>
          </Step>

          <Step n={d.kind === 'credit' || d.kind === 'debit' ? 4 : 3} title="Кога и как се плаща" done>
            <div className="grid gap-3 sm:grid-cols-2">
              <Labeled label="Дата на издаване">
                <input type="date" className={fieldClass} value={d.issueDate} onChange={(e) => actions.update(d.id, { issueDate: e.target.value })} />
              </Labeled>
              {d.kind !== 'proforma' && (
                <Labeled label="Дата на данъчното събитие">
                  <input type="date" className={fieldClass} value={d.taxDate} onChange={(e) => actions.update(d.id, { taxDate: e.target.value })} />
                </Labeled>
              )}
              <Labeled label="Начин на плащане">
                <select className={fieldClass} value={d.means} onChange={(e) => actions.update(d.id, { means: e.target.value as PaymentMeans })}>
                  {Object.entries(MEANS_NAME).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Labeled>
              {d.kind !== 'credit' && (
                <Labeled label="Падеж">
                  <input type="date" className={fieldClass} value={d.dueDate ?? ''} onChange={(e) => actions.update(d.id, { dueDate: e.target.value === '' ? undefined : e.target.value })} />
                </Labeled>
              )}
              <Labeled label="Валута">
                <select className={fieldClass} value={d.currency} onChange={(e) => actions.update(d.id, { currency: e.target.value as Currency })}>
                  <option value="EUR">Евро</option>
                  <option value="USD">Щатски долари</option>
                </select>
              </Labeled>
              {d.currency !== 'EUR' && (
                <div className="flex flex-col justify-end text-sm text-muted-foreground">
                  {rate === null ? 'Курсът на БНБ за датата на данъчното събитие още не е обявен.' : `Курс на БНБ за ${date(d.taxDate)}: 1 ${d.currency} = ${String(rate).replace('.', ',')} €. Общо в евро ${money(t.totalEur ?? 0)}.`}
                </div>
              )}
            </div>
            <Labeled label="Бележка върху документа">
              <textarea className="min-h-20 rounded-md border border-input p-3" value={d.note ?? ''} onChange={(e) => actions.update(d.id, { note: e.target.value })} />
            </Labeled>
          </Step>

          <Step n={d.kind === 'credit' || d.kind === 'debit' ? 5 : 4} title="Номер и е-фактура" done>
            <div className="grid gap-3 sm:grid-cols-2">
              <Labeled label={`№ ${d.kind === 'proforma' ? 'на проформата' : '(обща поредица с известията)'}`}>
                <input className={cn(fieldClass, 'font-mono')} value={d.number} onChange={(e) => actions.update(d.id, { number: e.target.value.replace(/\D/g, '').slice(0, 10) })} />
              </Labeled>
              <div className="flex flex-col justify-end text-sm text-muted-foreground">Предложен е следващият номер. Сменя се, докато е чернова, и назад в пропуск.</div>
              <Labeled label="Поръчка № (BT-13)">
                <input className={fieldClass} placeholder="по желание" value={d.orderRef ?? ''} onChange={(e) => actions.update(d.id, { orderRef: e.target.value })} />
              </Labeled>
              <Labeled label="Референция на купувача (BT-10)">
                <input className={fieldClass} placeholder="по желание" value={d.buyerRef ?? ''} onChange={(e) => actions.update(d.id, { buyerRef: e.target.value })} />
              </Labeled>
            </div>
            {d.kind !== 'proforma' && (
              <div className="rounded-xl bg-secondary p-3">
                <p className="mb-2 text-sm font-semibold">Какво носи е-фактурата</p>
                <EInvoiceChecks d={d} />
              </div>
            )}
          </Step>
        </div>
        <aside className="hidden lg:block">
          <div className="sticky top-8">{side}</div>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-3 bg-card px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] lg:hidden">
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-xs text-muted-foreground">{problems.length > 0 ? `Остават ${String(problems.length)}` : 'Готова'}</span>
          <span className="font-bold tabular-nums">{money(t.total, d.currency)}</span>
        </span>
        <Button variant="outline" size="sm" onClick={() => setPreview(true)}>
          <Eye /> Преглед
        </Button>
        <Button size="sm" disabled={problems.length > 0} onClick={() => actions.issue(d.id)}>
          Издай
        </Button>
      </div>
      <Sheet open={preview} onOpenChange={setPreview}>
        <SheetContent className="w-full overflow-y-auto p-4 sm:max-w-xl">
          <SheetTitle>Преглед</SheetTitle>
          <PaperDocument d={d} className="p-4" />
          {problems.length > 0 && (
            <div className="flex flex-col gap-1 rounded-xl bg-warning-soft p-3 text-sm text-warning">
              {problems.map((p) => (
                <p key={p.text}>· {p.text}</p>
              ))}
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

// --- Issued -----------------------------------------------------------------------------------------------------

function Issued({ d }: { readonly d: Doc }) {
  const nav = useInvoiceNav();
  const w = useInvoiceWorld();
  const [voiding, setVoiding] = useState(false);
  const linked = w.docs.filter((x) => x.relatedId === d.id);
  const open = (docId: string | undefined): void => nav.go({ doc: docId ?? '' });
  const p = partyOf(w, d);
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        back={
          <button type="button" onClick={() => nav.go({ doc: '' })}>
            Фактури за продажба
          </button>
        }
        title={docTitle(d)}
        description={
          <span className="flex flex-wrap items-center gap-2">
            {p?.name} · {date(d.issueDate)} <DocChips d={d} />
          </span>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem] xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="order-2 min-w-0 lg:order-1">
          <PaperDocument d={d} />
        </div>
        <aside className="order-1 flex flex-col gap-4 lg:order-2">
          {d.status === 'issued' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Плащане</CardTitle>
                <CardDescription>{d.paid ? `Платена на ${date(d.paidOn)}` : d.dueDate === undefined ? 'Без падеж' : `Падеж ${date(d.dueDate)}${isOverdue(d) ? ', просрочена' : ''}`}</CardDescription>
              </CardHeader>
              <CardContent>
                <Button className="w-full" variant={d.paid ? 'outline' : 'default'} onClick={() => actions.setPaid(d.id, !d.paid)}>
                  {d.paid ? 'Върни като неплатена' : 'Отбележи платена'}
                </Button>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Файлове</CardTitle>
              <CardDescription>{d.kind === 'proforma' ? 'Проформата не е данъчен документ: само PDF.' : 'PDF за хората, UBL за е-фактура (EN 16931).'}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                <DownloadButtons d={d} size="default" />
              </div>
              {d.kind !== 'proforma' && <EInvoiceChecks d={d} />}
            </CardContent>
          </Card>
          {d.status === 'issued' && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">{d.kind === 'proforma' ? 'Фактура' : 'Промяна'}</CardTitle>
                <CardDescription>{d.kind === 'proforma' ? 'Фактурата остава свързана с проформата.' : 'Издадената не се редактира: промяната е с известие.'}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {d.kind === 'proforma' && <Button onClick={() => open(actions.invoiceFromProforma(d.id))}>Издай фактура по нея</Button>}
                {d.kind === 'invoice' && (
                  <div className="grid grid-cols-2 gap-2">
                    <Button variant="outline" onClick={() => open(actions.noteFor(d.id, 'credit'))}>
                      Кредитно
                    </Button>
                    <Button variant="outline" onClick={() => open(actions.noteFor(d.id, 'debit'))}>
                      Дебитно
                    </Button>
                  </div>
                )}
                {voiding ? (
                  <VoidForm d={d} onDone={() => setVoiding(false)} />
                ) : (
                  <Button variant="ghost" className="text-destructive" onClick={() => setVoiding(true)}>
                    Анулирай
                  </Button>
                )}
              </CardContent>
            </Card>
          )}
          {linked.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Свързани</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-1">
                {linked.map((n) => (
                  <button key={n.id} type="button" className="flex justify-between gap-3 rounded-md px-2 py-1.5 text-left text-sm hover:bg-secondary" onClick={() => open(n.id)}>
                    <span>{docTitle(n)}</span>
                    <DocChips d={n} />
                  </button>
                ))}
              </CardContent>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
