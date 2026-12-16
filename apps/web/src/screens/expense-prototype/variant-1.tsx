/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway. Variant 1 „Регистърът е главен“, as the sales invoices: the register never leaves, the files
// are dropped on it and become rows that are scanned in place. An expense opens in the wide panel: the picture on the
// left, the whole form on the right, every error and warning under its own field. On a phone the picture is a strip
// at the top of the panel that follows the field in hand.
import { useState } from 'react';
import { Camera, LoaderCircle, RotateCw, Upload } from 'lucide-react';
import { AiLine } from '../../components/ai-line';
import { Button } from '../../components/button';
import { FilterChip } from '../../components/filter-chip';
import { PageHeader } from '../../components/page-header';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '../../components/sheet';
import { cn } from '../../components/utils';
import { GROUPS, NOT_PRINTED, STATUS_NAME, actions, awaitingOf, countsText, fieldsOf, problemsOf, sign, useExpenses, type Expense, type FieldId, type Status } from './expense-store';
import { DocCrop, DocView, ExpenseStatus, FieldRow, FileIcon, ProblemCounts, ProblemText, RejectButton, confirmBlock, useNav } from './shared';

const FILTERS: readonly Status[] = ['awaiting', 'confirmed', 'rejected'];

export function Variant1() {
  const nav = useNav();
  const all = useExpenses();
  const [over, setOver] = useState(false);
  const shown = all.filter((e) => nav.filter === '' || e.status === nav.filter || (nav.filter === 'awaiting' && e.status === 'scanning'));
  const open = all.find((e) => e.id === nav.doc);
  const waiting = awaitingOf(all).length;

  return (
    <section
      className="flex flex-col gap-stack"
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        actions.upload();
      }}
    >
      <PageHeader
        title="Разходи"
        description={waiting === 0 ? 'Няма разходи за потвърждение' : `${waiting} чакат потвърждение`}
        actions={
          <>
            <Button className="md:hidden" onClick={() => actions.upload('photo')}>
              <Camera />
              Снимай
            </Button>
            <Button variant="outline" className="md:hidden" onClick={() => actions.upload('pdf')}>
              <Upload />
              Качи файл
            </Button>
            <Button className="max-md:hidden" onClick={() => actions.upload()}>
              <Upload />
              Качи документи
            </Button>
          </>
        }
      />
      <div
        className={cn(
          'flex items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-input px-4 py-5 text-center text-sm text-muted-foreground max-md:hidden',
          over && 'border-primary bg-primary-soft text-primary-text',
        )}
      >
        <Upload aria-hidden="true" className="size-4" />
        Пусни PDF или снимки където и да е на страницата. AI ги сканира и попълва по един разход за всеки документ.
      </div>
      <div role="group" aria-label="Статус" className="flex flex-wrap gap-1.5">
        {FILTERS.map((status) => (
          <FilterChip key={status} pressed={nav.filter === status} count={all.filter((e) => e.status === status).length} onClick={() => nav.go({ filter: nav.filter === status ? '' : status })}>
            {STATUS_NAME[status]}
          </FilterChip>
        ))}
      </div>
      <div className="overflow-hidden rounded-3xl bg-card">
        <table aria-label="Разходи" className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground max-md:hidden">
            <tr className="border-b">
              <th scope="col" className="px-4 py-2.5 font-medium">
                Доставчик
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Номер
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Дата
              </th>
              <th scope="col" className="py-2.5 pr-3 font-medium">
                Статус
              </th>
              <th scope="col" className="px-4 py-2.5 text-right font-medium">
                Общо
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((e) => (
              <Row key={e.id} e={e} active={e.id === nav.doc} onOpen={() => nav.go({ doc: e.id })} />
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="p-6 text-center text-sm text-muted-foreground">Няма такива разходи.</p>}
      </div>
      <Sheet open={open !== undefined} onOpenChange={(next) => !next && nav.go({ doc: '' })}>
        {open !== undefined && <ReviewPanel key={open.id} e={open} onClose={() => nav.go({ doc: '' })} />}
      </Sheet>
    </section>
  );
}

function Row({ e, active, onOpen }: { readonly e: Expense; readonly active: boolean; readonly onOpen: () => void }) {
  const scanning = e.status === 'scanning';
  return (
    <tr
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => event.key === 'Enter' && onOpen()}
      className={cn('cursor-pointer border-b outline-none last:border-0 hover:bg-secondary focus-visible:bg-secondary', active && 'bg-primary-soft')}
    >
      <td className="px-4 py-3">
        <span className="flex items-center gap-2.5">
          {scanning ? <LoaderCircle aria-hidden="true" className="size-4 shrink-0 animate-spin text-primary" /> : <FileIcon e={e} />}
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{scanning ? 'AI сканира…' : e.values.supplierName}</span>
            <span className="truncate text-xs text-muted-foreground">
              {e.file.name} · качен {e.uploaded}
            </span>
            <span className="mt-1 flex flex-wrap items-center gap-2 md:hidden">
              <ExpenseStatus e={e} />
              <ProblemCounts e={e} />
            </span>
          </span>
        </span>
      </td>
      <td className="py-3 pr-3 tabular-nums max-md:hidden">{scanning ? '' : e.values.number || '—'}</td>
      <td className="py-3 pr-3 whitespace-nowrap tabular-nums max-md:hidden">{scanning ? '' : e.values.issuedOn}</td>
      <td className="py-3 pr-3 max-md:hidden">
        <span className="flex flex-wrap items-center gap-2">
          <ExpenseStatus e={e} />
          <ProblemCounts e={e} />
        </span>
      </td>
      <td className="px-4 py-3 text-right font-semibold whitespace-nowrap tabular-nums">{scanning ? '' : `${e.values.total} ${sign(e.values.currency)}`}</td>
    </tr>
  );
}

function ReviewPanel({ e, onClose }: { readonly e: Expense; readonly onClose: () => void }) {
  const [active, setActive] = useState<FieldId | null>(null);
  const problems = problemsOf(e);
  const general = problems.filter((p) => p.field === null);
  const block = confirmBlock(e);
  const scanning = e.status === 'scanning';
  // On a phone the strip shows the field in hand, or the first field with a problem.
  const stripField = active !== null && !NOT_PRINTED.includes(active) ? active : (problems.find((p) => p.field !== null && !NOT_PRINTED.includes(p.field))?.field ?? 'total');

  return (
    <SheetContent className="w-sheet-wide gap-0 p-0 max-md:rounded-none" onOpenAutoFocus={(event) => event.preventDefault()}>
      <SheetHeader className="p-4 pb-3 md:p-6 md:pb-4">
        <SheetTitle className="text-xl">{scanning ? 'AI сканира документа…' : e.values.supplierName || 'Разход'}</SheetTitle>
        <SheetDescription className="flex flex-wrap items-center gap-2">
          <FileIcon e={e} />
          {e.file.name}
          <ExpenseStatus e={e} />
        </SheetDescription>
      </SheetHeader>
      {/* The strip of a phone: the picture comes to the field in hand. */}
      <div className="sticky top-0 z-10 bg-background px-4 py-2 md:hidden">
        {scanning ? <DocView e={e} bare className="max-h-48" /> : <DocCrop e={e} field={stripField} className="h-28" />}
      </div>
      <div className="flex min-h-0 flex-1 items-start gap-6 px-4 md:px-6">
        <div className="sticky top-0 w-1/2 shrink-0 max-md:hidden">
          <DocView e={e} active={active} onPick={setActive} className="max-h-[calc(100dvh-11rem)]" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-5 pb-4">
          {scanning ? (
            <AiLine>AI чете документа и попълва полетата. Можеш да затвориш панела: разходът остава в регистъра.</AiLine>
          ) : (
            <>
              {e.status === 'awaiting' && (
                <AiLine>{problems.length === 0 ? 'AI попълни всичко и не намери проблеми. Сравни със снимката и потвърди.' : `AI попълни полетата. ${countsText(e)}: виж отбелязаните полета.`}</AiLine>
              )}
              {general.map((p) => (
                <div key={p.id} className="rounded-xl bg-destructive-soft p-3">
                  <ProblemText p={p} />
                </div>
              ))}
              {GROUPS.map((group) => (
                <fieldset key={group.title} className="flex flex-col gap-3">
                  <legend className="mb-3 text-xs font-semibold tracking-label text-muted-foreground uppercase">{group.title}</legend>
                  <div className="grid grid-cols-1 gap-x-3 gap-y-3 sm:grid-cols-2">
                    {fieldsOf(e, group.fields).map((field) => (
                      <div key={field} className={cn((field === 'supplierName' || field === 'description') && 'sm:col-span-2', field === 'total' && 'sm:col-start-2')}>
                        <FieldRow e={e} field={field} onFocus={() => setActive(field)} />
                      </div>
                    ))}
                  </div>
                  {group.title === 'Доставчик' && <p className="text-xs text-muted-foreground">Проверка на доставчика: {e.supplierCheck}</p>}
                  {group.title === 'Суми' && e.fxLine !== undefined && <p className="text-xs text-muted-foreground">{e.fxLine}</p>}
                </fieldset>
              ))}
            </>
          )}
        </div>
      </div>
      {!scanning && (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t bg-background px-4 py-3 md:px-6">
          {block !== null && e.status === 'awaiting' && <span className="text-sm text-destructive">{block}</span>}
          {e.status === 'awaiting' ? (
            <>
              <Button variant="ghost" size="icon" aria-label="Сканирай наново" title="Сканирай наново" onClick={() => actions.rescan(e.id)}>
                <RotateCw />
              </Button>
              <RejectButton e={e} onDone={onClose} />
              <Button
                disabled={block !== null}
                onClick={() => {
                  actions.confirm(e.id);
                  onClose();
                }}
              >
                Потвърди
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={() => actions.reopen(e.id)}>
              {e.status === 'confirmed' ? 'Поправи' : 'Върни за проверка'}
            </Button>
          )}
        </div>
      )}
    </SheetContent>
  );
}
