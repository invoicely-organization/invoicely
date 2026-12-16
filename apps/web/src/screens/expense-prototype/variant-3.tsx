/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values, no-restricted-syntax -- PROTOTYPE, throwaway: inline texts, sizes and measured positions. */
// PROTOTYPE, throwaway. Variant 3 „Документът е формата“. There is no form and no register: the picture is the screen.
// A new file opens at once and the fields show up on it while the AI reads. Every field the AI read is marked on the
// picture itself, yellow for a warning and red for an error; a click on a mark opens its editor right there (on a
// phone: a panel at the bottom with the cut of the picture). The other documents are a strip of thumbnails. Beside the
// picture is only what is not printed in it, the list of the marked problems and „Потвърди“.
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Camera, Check, LoaderCircle, RotateCw, Upload, X } from 'lucide-react';
import { AiLine } from '../../components/ai-line';
import { Button } from '../../components/button';
import { cn } from '../../components/utils';
import { GROUPS, NOT_PRINTED, actions, awaitingOf, countsOf, countsText, fieldsOf, labelOf, problemsOf, sign, useExpenses, type Expense, type FieldId } from './expense-store';
import { DocCrop, DocView, ExpenseStatus, FieldControl, FieldRow, ProblemActions, ProblemText, RejectButton, SeverityIcon, confirmBlock, useNav } from './shared';

function useIsPhone(): boolean {
  const [phone, setPhone] = useState(() => window.matchMedia('(max-width: 767px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width: 767px)');
    const on = () => setPhone(media.matches);
    media.addEventListener('change', on);
    return () => media.removeEventListener('change', on);
  }, []);
  return phone;
}

/** The fields with no place in the picture: they are edited beside it. */
function unprintedOf(e: Expense): readonly FieldId[] {
  const all = GROUPS.flatMap((g) => fieldsOf(e, g.fields));
  return all.filter((f) => NOT_PRINTED.includes(f) || e.truth[f] === '' || (e.printed.lang === 'en' && f === 'taxEventOn'));
}

export function Variant3() {
  const nav = useNav();
  const all = useExpenses();
  const phone = useIsPhone();
  const e = all.find((x) => x.id === nav.doc) ?? awaitingOf(all)[0] ?? all[0];
  const [selected, setSelected] = useState<FieldId | null>(null);
  useEffect(() => setSelected(null), [e?.id]);
  // The first document stays the open one when a scan finishes and joins the strip.
  useEffect(() => {
    if (nav.doc === null && e !== undefined) nav.go({ doc: e.id });
  });

  const upload = (kind?: 'photo' | 'pdf') => nav.go({ doc: actions.upload(kind) });

  if (e === undefined) return null;
  const problems = problemsOf(e);
  const unprinted = unprintedOf(e);
  const block = confirmBlock(e);
  const awaiting = e.status === 'awaiting';
  const after = () => {
    const next = awaitingOf(all).find((x) => x.id !== e.id);
    nav.go({ doc: next?.id ?? '' });
  };

  // A mark on the picture opens its editor; a field with no place in the picture takes the focus beside it.
  const pick = (field: FieldId | null) => {
    if (field !== null && unprinted.includes(field)) {
      setSelected(null);
      const el = document.getElementById(`f-${e.id}-${field}`);
      el?.scrollIntoView({ block: 'center' });
      el?.focus();
      return;
    }
    setSelected(field);
  };
  const withField = problems.filter((p) => p.field !== null);
  const nextProblem = () => {
    const at = withField.findIndex((p) => p.field === selected);
    pick(withField[(at + 1) % withField.length]?.field ?? null);
  };

  return (
    <section
      className="flex flex-col gap-4 md:flex-row md:items-start"
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        upload();
      }}
    >
      {/* The strip of the documents: a column on a desktop, rows of thumbnails on a phone. */}
      <div className="flex shrink-0 flex-wrap gap-2 md:sticky md:top-4 md:max-h-[calc(100dvh-4rem)] md:w-20 md:flex-col md:flex-nowrap md:overflow-y-auto">
        <h1 className="sr-only">Разходи</h1>
        <button
          type="button"
          onClick={() => upload()}
          aria-label="Качи документи"
          title="Качи документи (или ги пусни върху страницата)"
          className="flex h-20 w-16 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-input text-xs text-muted-foreground outline-none hover:border-primary hover:text-primary-text focus-visible:ring-2 focus-visible:ring-ring max-md:hidden md:w-full"
        >
          <Upload className="size-4" />
          Качи
        </button>
        {all.map((x) => (
          <Thumb key={x.id} e={x} current={x.id === e.id} onOpen={() => nav.go({ doc: x.id })} />
        ))}
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 text-sm">
            <span className="truncate font-semibold">{e.status === 'scanning' ? e.file.name : e.values.supplierName}</span>
            <ExpenseStatus e={e} />
          </span>
          {awaiting && <span className="text-xs text-muted-foreground">Натисни поле в документа, за да го поправиш</span>}
        </div>
        <Picture e={e} selected={phone ? null : selected} active={selected} onPick={awaiting ? pick : undefined} onClose={() => setSelected(null)} onNext={withField.length > 1 ? nextProblem : undefined} />
      </div>

      {/* Beside the picture: what is marked, what is not printed in it, and the confirmation. */}
      <aside className="flex w-full shrink-0 flex-col gap-4 max-md:pb-24 md:sticky md:top-4 md:w-72">
        {e.status === 'scanning' ? (
          <div className="flex items-center gap-3 rounded-3xl bg-card p-4 text-sm">
            <LoaderCircle aria-hidden="true" className="size-5 shrink-0 animate-spin text-primary" />
            AI чете документа. Полетата се появяват върху него.
          </div>
        ) : (
          <>
            {awaiting && (
              <div className="flex flex-col gap-2 rounded-3xl bg-card p-4">
                <AiLine>{problems.length === 0 ? 'AI не намери проблеми.' : `Отбелязано: ${countsText(e)}`}</AiLine>
                {problems.map((p) => (
                  <div key={p.id} className="flex flex-col gap-1.5">
                    <button type="button" onClick={() => pick(p.field)} disabled={p.field === null} className="flex flex-col gap-0.5 rounded-xl p-2 text-left text-sm outline-none enabled:hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring">
                      <span className="flex items-center gap-1.5 font-semibold">
                        <SeverityIcon severity={p.severity} />
                        {p.field === null ? 'Целият документ' : labelOf(e, p.field)}
                      </span>
                      <span className="text-muted-foreground">{p.text}</span>
                    </button>
                    {p.rejectOnly === true && (
                      <div className="px-2">
                        <RejectButton e={e} onDone={after} size="sm" />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-col gap-3 rounded-3xl bg-card p-4">
              <span className="text-xs font-semibold tracking-label text-muted-foreground uppercase">Не е в документа</span>
              {unprinted.map((field) => (
                <FieldRow key={field} e={e} field={field} />
              ))}
              <p className="text-xs text-muted-foreground">Проверка на доставчика: {e.supplierCheck}</p>
              {e.fxLine !== undefined && <p className="text-xs text-muted-foreground">{e.fxLine}</p>}
            </div>
            <div className="flex flex-col gap-2 max-md:hidden">
              <ConfirmButtons e={e} block={block} after={after} />
            </div>
          </>
        )}
      </aside>

      {/* The phone: the bar at the bottom walks through the marked fields and confirms; the camera is always at hand. */}
      {phone && selected === null && (
        <div className="fixed inset-x-0 bottom-0 z-20 flex items-center gap-2 border-t bg-background px-4 py-3">
          {awaiting && withField.length > 0 && (
            <Button variant="outline" size="sm" className="min-w-0 shrink" onClick={nextProblem}>
              <ProblemDots e={e} />
              Покажи
            </Button>
          )}
          <span className="ml-auto flex items-center gap-2">
            {awaiting && (
              <Button
                disabled={block !== null}
                onClick={() => {
                  actions.confirm(e.id);
                  after();
                }}
              >
                Потвърди
              </Button>
            )}
            <Button variant="inverse" size="icon" aria-label="Снимай" onClick={() => upload('photo')}>
              <Camera />
            </Button>
          </span>
        </div>
      )}
      {phone && selected !== null && (
        <div role="dialog" aria-label={labelOf(e, selected)} className="fixed inset-x-0 bottom-0 z-30 flex flex-col gap-3 rounded-t-3xl border-t bg-background p-4 shadow-lg">
          <DocCrop e={e} field={selected} className="h-24" />
          <Editor e={e} field={selected} onClose={() => setSelected(null)} onNext={withField.length > 1 ? nextProblem : undefined} />
        </div>
      )}
    </section>
  );
}

function ProblemDots({ e }: { readonly e: Expense }) {
  const { errors, warnings } = countsOf(e);
  return (
    <span className="flex items-center gap-1.5">
      {errors > 0 && (
        <span className="flex items-center gap-0.5 text-destructive">
          <SeverityIcon severity="error" />
          {errors}
        </span>
      )}
      {warnings > 0 && (
        <span className="flex items-center gap-0.5 text-warning">
          <SeverityIcon severity="warning" />
          {warnings}
        </span>
      )}
    </span>
  );
}

function ConfirmButtons({ e, block, after }: { readonly e: Expense; readonly block: string | null; readonly after: () => void }) {
  if (e.status !== 'awaiting') {
    return (
      <Button variant="outline" onClick={() => actions.reopen(e.id)}>
        {e.status === 'confirmed' ? 'Поправи' : 'Върни за проверка'}
      </Button>
    );
  }
  return (
    <>
      <span className="font-display text-2xl font-bold tabular-nums">
        {e.values.total} {sign(e.values.currency)}
      </span>
      {block !== null && <span className="text-sm text-destructive">{block}</span>}
      <Button
        disabled={block !== null}
        onClick={() => {
          actions.confirm(e.id);
          after();
        }}
      >
        Потвърди
      </Button>
      <span className="flex gap-2">
        <RejectButton e={e} onDone={after} />
        <Button variant="ghost" size="icon" aria-label="Сканирай наново" title="Сканирай наново" onClick={() => actions.rescan(e.id)}>
          <RotateCw />
        </Button>
      </span>
    </>
  );
}

function Thumb({ e, current, onOpen }: { readonly e: Expense; readonly current: boolean; readonly onOpen: () => void }) {
  const { errors, warnings } = countsOf(e);
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={e.status === 'scanning' ? e.file.name : e.values.supplierName}
      aria-current={current}
      className={cn('relative h-20 w-16 shrink-0 overflow-hidden rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring md:w-full', current ? 'ring-3 ring-primary' : 'opacity-80 hover:opacity-100')}
    >
      <DocView e={e} bare className="pointer-events-none size-full overflow-hidden rounded-none" />
      <span className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-background shadow">
        {e.status === 'scanning' && <LoaderCircle className="size-3.5 animate-spin text-primary" />}
        {e.status === 'confirmed' && <Check className="size-3.5 text-success" />}
        {e.status === 'rejected' && <X className="size-3.5 text-muted-foreground" />}
        {e.status === 'awaiting' && (errors > 0 ? <SeverityIcon severity="error" className="size-3.5" /> : warnings > 0 ? <SeverityIcon severity="warning" className="size-3.5" /> : <span className="size-2 rounded-full bg-success" />)}
      </span>
    </button>
  );
}

interface PictureProps {
  readonly e: Expense;
  /** The field whose editor floats at its mark (a desktop). */
  readonly selected: FieldId | null;
  readonly active: FieldId | null;
  readonly onPick: ((field: FieldId) => void) | undefined;
  readonly onClose: () => void;
  readonly onNext: (() => void) | undefined;
}

// The picture with the marks, and on a desktop the editor of the picked field right under its mark.
function Picture({ e, selected, active, onPick, onClose, onNext }: PictureProps) {
  const box = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ readonly x: number; readonly y: number } | null>(null);
  const WIDTH = 304;

  useLayoutEffect(() => {
    const scroller = box.current;
    const el = selected === null ? null : scroller?.querySelector(`[data-field="${selected}"]`);
    if (scroller == null || el == null) {
      setAt(null);
      return;
    }
    const a = scroller.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const x = b.left - a.left + scroller.scrollLeft;
    setAt({ x: Math.max(8, Math.min(x, scroller.clientWidth - WIDTH - 8)), y: b.bottom - a.top + scroller.scrollTop + 8 });
  }, [selected, e.id]);

  return (
    <DocView e={e} boxRef={box} marks active={active} {...(onPick === undefined ? {} : { onPick })}>
      {selected !== null && at !== null && (
        <div role="dialog" aria-label={labelOf(e, selected)} className="absolute z-10 flex flex-col gap-3 rounded-2xl bg-background p-4 shadow-lg ring-1 ring-border" style={{ left: at.x, top: at.y, width: WIDTH }}>
          <Editor e={e} field={selected} onClose={onClose} onNext={onNext} />
        </div>
      )}
    </DocView>
  );
}

// The editor of one field: what the AI read, the problems of the field, and on to the next marked one.
function Editor({ e, field, onClose, onNext }: { readonly e: Expense; readonly field: FieldId; readonly onClose: () => void; readonly onNext: (() => void) | undefined }) {
  const id = `edit-${e.id}-${field}`;
  const mine = problemsOf(e).filter((p) => p.field === field);
  return (
    <>
      <label htmlFor={id} className="text-sm font-semibold">
        {labelOf(e, field)}
      </label>
      <FieldControl key={field} e={e} field={field} id={id} autoFocus />
      {mine.map((p) => (
        <div key={p.id} className="flex flex-col gap-1.5">
          <ProblemText p={p} />
          <ProblemActions e={e} p={p} />
        </div>
      ))}
      <div className="flex justify-end gap-2">
        {onNext !== undefined && (
          <Button variant="ghost" size="sm" onClick={onNext}>
            Следващо отбелязано
          </Button>
        )}
        <Button variant="inverse" size="sm" onClick={onClose}>
          Готово
        </Button>
      </div>
    </>
  );
}
