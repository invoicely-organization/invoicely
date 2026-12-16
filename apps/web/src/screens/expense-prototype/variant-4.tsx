/* eslint-disable invoicely/no-bulgarian-text -- PROTOTYPE, throwaway: inline texts. */
// PROTOTYPE, throwaway. Variant 4 „Сглобен“, what Yoan picked on 17.12.2026 from the first three: the expenses are the
// blocks of variant 2 (a small picture and a few facts), an expense opens in the panel of variant 1 (the picture on the
// left, the whole form on the right), with the tag of variant 3 on the picture and the camera of variant 2 on a phone.
// While the scan runs nothing is known but the file, so a block shows its picture and a skeleton in place of the facts.
import { useState } from 'react';
import { Camera, LoaderCircle, Upload } from 'lucide-react';
import { Button } from '../../components/button';
import { FilterChip } from '../../components/filter-chip';
import { PageHeader } from '../../components/page-header';
import { Sheet } from '../../components/sheet';
import { Skeleton } from '../../components/skeleton';
import { cn } from '../../components/utils';
import { STATUS_NAME, actions, awaitingOf, sign, useExpenses, type Expense, type Status } from './expense-store';
import { DocView, ExpenseStatus, ProblemCounts, useNav } from './shared';
import { ReviewPanel } from './variant-1';
import { CameraScreen } from './variant-2';

const FILTERS: readonly Status[] = ['awaiting', 'confirmed', 'rejected'];

export function Variant4() {
  const nav = useNav();
  const all = useExpenses();
  const [over, setOver] = useState(false);
  const [camera, setCamera] = useState(false);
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
          <Button className="max-md:hidden" onClick={() => actions.upload()}>
            <Upload />
            Качи документи
          </Button>
        }
      />
      <div className="flex flex-col gap-2 md:hidden">
        <Button size="lg" className="h-14 text-lg" onClick={() => setCamera(true)}>
          <Camera />
          Снимай фактура
        </Button>
        <Button variant="outline" onClick={() => actions.upload('pdf')}>
          <Upload />
          Качи PDF или снимка
        </Button>
      </div>
      <div role="group" aria-label="Статус" className="flex flex-wrap gap-1.5">
        {FILTERS.map((status) => (
          <FilterChip key={status} pressed={nav.filter === status} count={all.filter((e) => e.status === status).length} onClick={() => nav.go({ filter: nav.filter === status ? '' : status })}>
            {STATUS_NAME[status]}
          </FilterChip>
        ))}
      </div>
      <ul className={cn('grid grid-cols-1 gap-3 rounded-3xl sm:grid-cols-2 xl:grid-cols-3', over && 'outline-2 outline-offset-4 outline-primary outline-dashed')}>
        {shown.map((e) => (
          <li key={e.id}>
            <Block e={e} active={e.id === nav.doc} onOpen={() => nav.go({ doc: e.id })} />
          </li>
        ))}
      </ul>
      {shown.length === 0 && <p className="rounded-3xl bg-card p-6 text-center text-sm text-muted-foreground">Няма такива разходи.</p>}
      <p className="text-center text-xs text-muted-foreground max-md:hidden">Пусни PDF или снимки където и да е на страницата.</p>
      <Sheet open={open !== undefined} onOpenChange={(next) => !next && nav.go({ doc: '' })}>
        {open !== undefined && <ReviewPanel key={open.id} e={open} merged onClose={() => nav.go({ doc: '' })} />}
      </Sheet>
      {camera && <CameraScreen onClose={() => setCamera(false)} />}
    </section>
  );
}

// A block: the small picture and, once the scan has read them, the supplier, the date, the number and the sum. Before
// that only the picture and the file name are known: the rest is a skeleton of the same lines.
function Block({ e, active, onOpen }: { readonly e: Expense; readonly active: boolean; readonly onOpen: () => void }) {
  const scanning = e.status === 'scanning';
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-busy={scanning}
      className={cn('flex w-full items-center gap-3 rounded-3xl bg-card p-3 text-left outline-none hover:inset-shadow-line-strong focus-visible:ring-2 focus-visible:ring-ring', active && 'ring-2 ring-primary')}
    >
      <DocView e={e} bare className="pointer-events-none h-24 w-20 shrink-0 overflow-hidden rounded-xl" />
      {scanning ? (
        <span className="flex min-w-0 flex-1 flex-col gap-2">
          <Skeleton className="h-4 w-3/5" />
          <span className="flex items-center gap-1.5 truncate text-xs text-muted-foreground">
            <LoaderCircle aria-hidden="true" className="size-3.5 shrink-0 animate-spin text-primary" />
            AI сканира {e.file.name}
          </span>
          <span className="flex items-center justify-between gap-2">
            <Skeleton className="h-5 w-28 rounded-full" />
            <Skeleton className="h-4 w-16" />
          </span>
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="truncate font-semibold">{e.values.supplierName}</span>
          <span className="truncate text-xs text-muted-foreground">
            {e.values.issuedOn || '—'} · № {e.values.number || '—'}
          </span>
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex flex-wrap items-center gap-2">
              <ExpenseStatus e={e} />
              <ProblemCounts e={e} />
            </span>
            <span className="font-semibold whitespace-nowrap tabular-nums">
              {e.values.total} {sign(e.values.currency)}
            </span>
          </span>
        </span>
      )}
    </button>
  );
}
