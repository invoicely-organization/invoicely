/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values -- PROTOTYPE, throwaway: inline texts and sizes. */
// PROTOTYPE, throwaway. Variant 2 „Опашка: само проблемите“. Uploading is its own step: on a phone a camera that
// takes invoice after invoice (several pages each), on a desktop one big drop area. What comes out is a queue, and the
// check goes through it one expense at a time. The check is not a form: it shows who, how much and when, and then one
// card for every error and warning, each with the cut of the picture around its field. The other fields are folded.
import { useState } from 'react';
import { Camera, Check, ChevronLeft, ChevronRight, LoaderCircle, Upload, X } from 'lucide-react';
import { AiLine } from '../../components/ai-line';
import { Button } from '../../components/button';
import { PageHeader } from '../../components/page-header';
import { cn } from '../../components/utils';
import { GROUPS, NOT_PRINTED, actions, awaitingOf, fieldsOf, labelOf, problemsOf, sign, useExpenses, type Expense, type Problem } from './expense-store';
import { DocCrop, DocView, ExpenseStatus, FieldControl, FieldRow, FileIcon, ProblemActions, ProblemCounts, ProblemText, RejectButton, confirmBlock, useNav } from './shared';

export function Variant2() {
  const nav = useNav();
  const all = useExpenses();
  const [camera, setCamera] = useState(false);
  const open = all.find((e) => e.id === nav.doc);
  if (open !== undefined) return <Review e={open} all={all} />;

  const queue = awaitingOf(all);
  const scanning = all.filter((e) => e.status === 'scanning');
  const done = all.filter((e) => e.status === 'confirmed' || e.status === 'rejected');

  return (
    <section className="flex flex-col gap-stack">
      <PageHeader title="Разходи" description="Снимай или качи. AI попълва, ти само проверяваш отбелязаното." />
      {/* The phone: the camera is the main thing of the screen. */}
      <div className="flex flex-col gap-2 md:hidden">
        <Button size="lg" className="h-16 text-lg" onClick={() => setCamera(true)}>
          <Camera />
          Снимай фактура
        </Button>
        <Button variant="outline" onClick={() => actions.upload('pdf')}>
          <Upload />
          Качи PDF или снимка
        </Button>
      </div>
      <button
        type="button"
        onClick={() => actions.upload()}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          actions.upload();
        }}
        className="flex flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-input bg-card px-6 py-10 text-center outline-none hover:border-primary focus-visible:ring-2 focus-visible:ring-ring max-md:hidden"
      >
        <Upload aria-hidden="true" className="size-6 text-primary" />
        <span className="text-lg font-semibold">Пусни тук PDF или снимки, или избери файлове</span>
        <span className="text-sm text-muted-foreground">Колкото искаш наведнъж. AI ги сканира и ги нарежда за проверка.</span>
      </button>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold">За проверка ({queue.length})</h2>
        {queue[0] !== undefined && (
          <Button variant="inverse" onClick={() => nav.go({ doc: queue[0]?.id ?? '' })}>
            Провери наред
            <ChevronRight />
          </Button>
        )}
      </div>
      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {scanning.map((e) => (
          <li key={e.id} className="flex items-center gap-3 rounded-3xl bg-card p-3">
            <DocView e={e} bare className="h-24 w-20 shrink-0 overflow-hidden rounded-xl" />
            <span className="flex min-w-0 flex-col gap-1">
              <span className="flex items-center gap-2 font-medium">
                <LoaderCircle aria-hidden="true" className="size-4 animate-spin text-primary" />
                AI сканира…
              </span>
              <span className="truncate text-xs text-muted-foreground">{e.file.name}</span>
            </span>
          </li>
        ))}
        {queue.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => nav.go({ doc: e.id })}
              className="flex w-full items-center gap-3 rounded-3xl bg-card p-3 text-left outline-none hover:inset-shadow-line-strong focus-visible:ring-2 focus-visible:ring-ring"
            >
              <DocView e={e} bare className="h-24 w-20 shrink-0 overflow-hidden rounded-xl" />
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate font-semibold">{e.values.supplierName}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {e.values.issuedOn} · № {e.values.number || '—'}
                </span>
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <ProblemCounts e={e} />
                  <span className="font-semibold tabular-nums">
                    {e.values.total} {sign(e.values.currency)}
                  </span>
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {queue.length === 0 && scanning.length === 0 && <p className="rounded-3xl bg-card p-6 text-center text-sm text-muted-foreground">Няма нищо за проверка.</p>}

      {done.length > 0 && (
        <>
          <h2 className="font-display text-xl font-bold">Готови ({done.length})</h2>
          <ul className="overflow-hidden rounded-3xl bg-card text-sm">
            {done.map((e) => (
              <li key={e.id} className="border-b last:border-0">
                <button type="button" onClick={() => nav.go({ doc: e.id })} className="flex w-full items-center gap-3 px-4 py-3 text-left outline-none hover:bg-secondary focus-visible:bg-secondary">
                  <FileIcon e={e} />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="truncate font-medium">{e.values.supplierName}</span>
                    <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {e.values.issuedOn} <ExpenseStatus e={e} />
                    </span>
                  </span>
                  <span className="font-semibold whitespace-nowrap tabular-nums">
                    {e.values.total} {sign(e.values.currency)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {camera && <CameraScreen onClose={() => setCamera(false)} />}
    </section>
  );
}

// The camera of a phone, drawn: in the product it is the camera of the phone itself (<input capture>). An invoice can
// have several pages; „Готово“ sends it to the scan and the camera stays for the next one.
export function CameraScreen({ onClose }: { readonly onClose: () => void }) {
  const [pages, setPages] = useState(0);
  const [sent, setSent] = useState(0);
  return (
    <div role="dialog" aria-label="Камера" className="fixed inset-0 z-50 flex flex-col bg-black text-white">
      <div className="flex items-center justify-between p-4">
        <span className="text-sm">{sent === 0 ? 'Насочи към фактурата' : `${sent} ${sent === 1 ? 'фактура е изпратена' : 'фактури са изпратени'} за сканиране`}</span>
        <button type="button" onClick={onClose} aria-label="Затвори камерата" className="rounded-full bg-white/15 p-2">
          <X className="size-5" />
        </button>
      </div>
      <div className="mx-4 flex flex-1 items-center justify-center rounded-3xl border-2 border-dashed border-white/50 bg-stone-800 text-center text-sm text-white/70">
        {pages === 0 ? 'Целият лист да е в рамката' : `Снимани страници: ${pages}. Има ли още страница?`}
      </div>
      <div className="flex items-center justify-between gap-3 p-6">
        <span className="w-28 text-xs text-white/70">{pages > 0 ? `${pages} стр.` : ''}</span>
        <button type="button" onClick={() => setPages(pages + 1)} aria-label={pages === 0 ? 'Снимай' : 'Снимай още една страница'} className="size-18 rounded-full border-4 border-white bg-white/30 outline-none active:bg-white" />
        <Button
          className="w-28"
          disabled={pages === 0}
          onClick={() => {
            actions.upload('photo');
            setSent(sent + 1);
            setPages(0);
          }}
        >
          <Check />
          Готово
        </Button>
      </div>
    </div>
  );
}

function Review({ e, all }: { readonly e: Expense; readonly all: readonly Expense[] }) {
  const nav = useNav();
  const [picture, setPicture] = useState(false);
  const queue = awaitingOf(all);
  const at = queue.findIndex((x) => x.id === e.id);
  const next = queue.find((x, i) => i > at && x.id !== e.id) ?? queue.find((x) => x.id !== e.id);
  const problems = problemsOf(e);
  const block = confirmBlock(e);
  const awaiting = e.status === 'awaiting';
  const leave = () => nav.go({ doc: next?.id ?? '' });

  return (
    <section className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={() => nav.go({ doc: '' })}>
          <ChevronLeft />
          Разходи
        </Button>
        {at !== -1 && (
          <span className="flex items-center gap-1 text-sm text-muted-foreground">
            <Button variant="ghost" size="icon" aria-label="Предишен" disabled={at === 0} onClick={() => nav.go({ doc: queue[at - 1]?.id ?? '' })}>
              <ChevronLeft />
            </Button>
            {at + 1} от {queue.length}
            <Button variant="ghost" size="icon" aria-label="Следващ" disabled={at === queue.length - 1} onClick={() => nav.go({ doc: queue[at + 1]?.id ?? '' })}>
              <ChevronRight />
            </Button>
          </span>
        )}
      </div>
      <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-2">
        <div className="md:sticky md:top-4">
          {/* A phone shows the whole picture only on demand: every card below carries its own cut of it. */}
          <Button variant="outline" size="sm" className="w-full md:hidden" onClick={() => setPicture(!picture)}>
            <FileIcon e={e} />
            {picture ? 'Скрий снимката' : 'Виж цялата снимка'}
          </Button>
          <DocView e={e} className={cn('md:max-h-[calc(100dvh-8rem)]', !picture && 'max-md:hidden', picture && 'max-md:mt-2')} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          {e.status === 'scanning' ? (
            <div className="flex items-center gap-3 rounded-3xl bg-card p-5">
              <LoaderCircle aria-hidden="true" className="size-5 animate-spin text-primary" />
              AI сканира документа…
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1 rounded-3xl bg-card p-5">
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-display text-xl font-bold">{e.values.supplierName}</span>
                  <ExpenseStatus e={e} />
                </span>
                <span className="text-sm text-muted-foreground">
                  {e.values.kind} № {e.values.number || '—'} от {e.values.issuedOn || '—'}
                </span>
                <span className="mt-2 font-display text-3xl font-bold tabular-nums">
                  {e.values.total} {sign(e.values.currency)}
                </span>
                {e.rates.map((rate, i) => (
                  <span key={rate} className="text-sm text-muted-foreground tabular-nums">
                    {rate}: основа {e.values[i === 0 ? 'base0' : 'base1']}, ДДС {e.values[i === 0 ? 'vat0' : 'vat1']}
                  </span>
                ))}
                {e.fxLine !== undefined && <span className="text-xs text-muted-foreground">{e.fxLine}</span>}
                <span className="mt-1 text-xs text-muted-foreground">Проверка на доставчика: {e.supplierCheck}</span>
              </div>

              {awaiting &&
                (problems.length === 0 ? (
                  <div className="flex items-start gap-2 rounded-3xl bg-success-soft p-4 text-sm">
                    <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
                    Няма нищо отбелязано. Сравни доставчика, датата и сумата със снимката и потвърди.
                  </div>
                ) : (
                  <>
                    <AiLine>AI попълни всичко останало. Провери само тези {problems.length === 1 ? 'едно' : problems.length}:</AiLine>
                    {problems.map((p) => (
                      <ProblemCard key={p.id} e={e} p={p} onRejected={leave} />
                    ))}
                  </>
                ))}

              <details className="rounded-3xl bg-card p-5" open={!awaiting}>
                <summary className="cursor-pointer text-sm font-semibold">Всички полета</summary>
                <div className="mt-4 flex flex-col gap-5">
                  {GROUPS.map((group) => (
                    <fieldset key={group.title}>
                      <legend className="mb-3 text-xs font-semibold tracking-label text-muted-foreground uppercase">{group.title}</legend>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {fieldsOf(e, group.fields).map((field) => (
                          <FieldRow key={field} e={e} field={field} />
                        ))}
                      </div>
                    </fieldset>
                  ))}
                </div>
              </details>
            </>
          )}
        </div>
      </div>
      {e.status !== 'scanning' && (
        <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-end gap-2 border-t bg-canvas px-4 py-3 md:-mx-8 md:px-8">
          {awaiting ? (
            <>
              {block !== null && <span className="text-sm text-destructive max-md:w-full max-md:text-right">{block}</span>}
              {next !== undefined && (
                <Button variant="ghost" onClick={leave}>
                  Пропусни
                </Button>
              )}
              <RejectButton e={e} onDone={leave} />
              <Button
                disabled={block !== null}
                onClick={() => {
                  actions.confirm(e.id);
                  leave();
                }}
              >
                Потвърди{next !== undefined && <span className="max-md:hidden">и следващ</span>}
              </Button>
            </>
          ) : (
            <Button variant="outline" onClick={() => actions.reopen(e.id)}>
              {e.status === 'confirmed' ? 'Поправи' : 'Върни за проверка'}
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

// One error or warning: what is wrong, the place in the picture, the field to fix it in.
function ProblemCard({ e, p, onRejected }: { readonly e: Expense; readonly p: Problem; readonly onRejected: () => void }) {
  const cut = p.field !== null && !NOT_PRINTED.includes(p.field) ? p.field : null;
  return (
    <div className={cn('flex flex-col gap-3 rounded-3xl border-l-4 bg-card p-4', p.severity === 'error' ? 'border-destructive' : 'border-warning')}>
      <span className={cn('text-xs font-semibold tracking-label uppercase', p.severity === 'error' ? 'text-destructive' : 'text-warning')}>
        {p.severity === 'error' ? 'Грешка' : 'Провери'}
        {p.field !== null && ` · ${labelOf(e, p.field)}`}
      </span>
      <ProblemText p={p} className="text-foreground" />
      {cut !== null && <DocCrop e={e} field={cut} />}
      {p.fields.length > 0 && (
        <div className={cn('grid gap-2', p.fields.length > 1 ? 'grid-cols-2' : 'grid-cols-1')}>
          {p.fields.map((field) => (
            <label key={field} className="flex min-w-0 flex-col gap-1 text-xs text-muted-foreground">
              {p.fields.length > 1 && labelOf(e, field)}
              <FieldControl e={e} field={field} />
            </label>
          ))}
        </div>
      )}
      <ProblemActions e={e} p={p} />
      {p.rejectOnly === true && (
        <div>
          <RejectButton e={e} onDone={onRejected} size="sm" />
        </div>
      )}
    </div>
  );
}
