/* eslint-disable invoicely/no-bulgarian-text -- PROTOTYPE, throwaway: inline texts. */
// PROTOTYPE, throwaway. Variant 4 „Сглобен“, what Yoan picked on 17.12.2026 from the first three: the expenses are the
// blocks of variant 2 (a small picture and a few facts), an expense opens in the panel of variant 1 (the picture on the
// left, the whole form on the right), with the tag of variant 3 on the picture and the camera of variant 2 on a phone.
// While the scan runs nothing is known but the file, so a block shows its picture and a skeleton in place of the facts.
import { useState } from 'react';
import { Camera, LoaderCircle, Upload } from 'lucide-react';
import { Button } from '../../components/button';
import { PageHeader } from '../../components/page-header';
import { Sheet } from '../../components/sheet';
import { Skeleton } from '../../components/skeleton';
import { cn } from '../../components/utils';
import { actions, awaitingOf, cents, money, sign, useExpenses, type Expense } from './expense-store';
import { DocView, ExpenseStatus, ProblemCounts, useNav } from './shared';
import { ReviewPanel } from './variant-1';
import { CameraScreen } from './variant-2';

export function Variant4() {
  const nav = useNav();
  const all = useExpenses();
  const [over, setOver] = useState(false);
  const [camera, setCamera] = useState(false);
  // What still waits (being scanned or awaiting a confirmation) is blocks; what is settled is the table, as the sales.
  const pending = all.filter((e) => e.status === 'scanning' || e.status === 'awaiting');
  const done = all.filter((e) => e.status === 'confirmed' || e.status === 'rejected');
  const confirmedSum = done.filter((e) => e.status === 'confirmed' && e.values.currency === 'EUR').reduce((sum, e) => sum + (cents(e.values.total) ?? 0), 0);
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
      <h2 className="font-display text-xl font-bold">За проверка ({waiting})</h2>
      <ul className={cn('grid grid-cols-1 gap-3 rounded-3xl sm:grid-cols-2 xl:grid-cols-3', over && 'outline-2 outline-offset-4 outline-primary outline-dashed')}>
        {pending.map((e) => (
          <li key={e.id}>
            <Block e={e} active={e.id === nav.doc} onOpen={() => nav.go({ doc: e.id })} />
          </li>
        ))}
      </ul>
      {pending.length === 0 && <p className="rounded-3xl bg-card p-6 text-center text-sm text-muted-foreground">Няма нищо за проверка.</p>}
      <p className="text-center text-xs text-muted-foreground max-md:hidden">Пусни PDF или снимки където и да е на страницата.</p>
      {done.length > 0 && (
        <>
          <h2 className="font-display text-xl font-bold">Потвърдени</h2>
          <div className="overflow-hidden rounded-3xl bg-card">
            <table aria-label="Потвърдени разходи" className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground max-md:hidden">
                <tr className="border-b">
                  <th scope="col" className="px-4 py-2.5 font-medium">
                    Номер
                  </th>
                  <th scope="col" className="py-2.5 pr-3 font-medium">
                    Дата
                  </th>
                  <th scope="col" className="py-2.5 pr-3 font-medium">
                    Доставчик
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
                <tr className="bg-secondary">
                  <th scope="rowgroup" colSpan={5} className="px-4 py-1.5 text-xs font-semibold text-muted-foreground">
                    <span className="flex justify-between gap-3">
                      <span className="tracking-label uppercase">Декември 2026</span>
                      <span className="tabular-nums">потвърдени {money(confirmedSum)} €</span>
                    </span>
                  </th>
                </tr>
                {done.map((e) => (
                  <tr
                    key={e.id}
                    tabIndex={0}
                    onClick={() => nav.go({ doc: e.id })}
                    onKeyDown={(event) => event.key === 'Enter' && nav.go({ doc: e.id })}
                    className={cn('cursor-pointer border-b outline-none last:border-0 hover:bg-secondary focus-visible:bg-secondary', e.id === nav.doc && 'bg-primary-soft')}
                  >
                    <td className="px-4 py-2.5 whitespace-nowrap tabular-nums max-md:hidden">{e.values.number}</td>
                    <td className="py-2.5 pr-3 whitespace-nowrap tabular-nums max-md:hidden">{e.values.issuedOn}</td>
                    <td className="py-2.5 pr-3 font-medium max-md:pl-4">
                      <span className="block truncate">{e.values.supplierName}</span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs font-normal text-muted-foreground md:hidden">
                        {e.values.issuedOn} · № {e.values.number} <ExpenseStatus e={e} />
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 max-md:hidden">
                      <ExpenseStatus e={e} />
                    </td>
                    <td className={cn('px-4 py-2.5 text-right font-semibold whitespace-nowrap tabular-nums', e.status === 'rejected' && 'line-through')}>
                      {e.values.total} {sign(e.values.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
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
