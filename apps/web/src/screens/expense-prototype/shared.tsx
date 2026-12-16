/* eslint-disable invoicely/no-bulgarian-text, invoicely/no-arbitrary-tailwind-values, no-restricted-syntax -- PROTOTYPE, throwaway: inline texts, sizes and measured positions. */
// PROTOTYPE, throwaway. What the three variants share: the picture of the document (drawn, not a real file), a cut of
// it around one field, the control of a field, the line of a problem and the address of the prototype. The layouts
// are in the variants.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { CircleAlert, FileText, Image as ImageIcon, TriangleAlert, ZoomIn, ZoomOut } from 'lucide-react';
import { Button } from '../../components/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../../components/dropdown-menu';
import { Input } from '../../components/input';
import { StatusBadge, type StatusTone } from '../../components/status-badge';
import { cn } from '../../components/utils';
import { REJECT_REASONS, STATUS_NAME, actions, labelOf, problemsOf, sign, type Expense, type FieldId, type Problem, type Severity } from './expense-store';

// --- The address -----------------------------------------------------------------------------------------------------

export interface Nav {
  readonly v: string;
  readonly doc: string | null;
  readonly phone: boolean;
  readonly filter: string;
  readonly go: (patch: Record<string, string>) => void;
}

/** ?v= the variant, ?doc= the open expense, ?filter= the filter of the register, ?phone=1 the phone frame. */
export function useNav(): Nav {
  const search: Record<string, string | undefined> = useSearch({ strict: false });
  const { companyId = '' } = useParams({ strict: false });
  const navigate = useNavigate();
  return {
    v: search['v'] ?? '1',
    doc: search['doc'] ?? null,
    phone: search['phone'] === '1',
    filter: search['filter'] ?? '',
    go: (patch) => {
      const next: Record<string, string> = {};
      for (const [k, value] of Object.entries({ ...search, ...patch })) if (value !== undefined && value !== '') next[k] = value;
      void navigate({ to: '/c/$companyId/expenses', params: { companyId }, search: next } as never);
    },
  };
}

// --- Small pieces ----------------------------------------------------------------------------------------------------

const TONE: Record<Expense['status'], StatusTone> = { scanning: 'neutral', awaiting: 'warning', confirmed: 'success', rejected: 'neutral' };

export function ExpenseStatus({ e }: { readonly e: Expense }) {
  return <StatusBadge tone={TONE[e.status]} label={e.status === 'rejected' && e.rejectReason !== undefined ? `Отхвърлен: ${e.rejectReason.toLocaleLowerCase('bg')}` : STATUS_NAME[e.status]} />;
}

export function FileIcon({ e, className }: { readonly e: Expense; readonly className?: string }) {
  const Icon = e.file.kind === 'photo' ? ImageIcon : FileText;
  return <Icon aria-hidden="true" className={cn('size-4 shrink-0 text-muted-foreground', className)} />;
}

export function SeverityIcon({ severity, className }: { readonly severity: Severity; readonly className?: string }) {
  const Icon = severity === 'error' ? CircleAlert : TriangleAlert;
  return <Icon aria-hidden="true" className={cn('size-4 shrink-0', severity === 'error' ? 'text-destructive' : 'text-warning', className)} />;
}

/** The dots of a row: how many errors and warnings an expense has. */
export function ProblemCounts({ e, className }: { readonly e: Expense; readonly className?: string }) {
  const all = problemsOf(e);
  const errors = all.filter((p) => p.severity === 'error').length;
  const warnings = all.length - errors;
  if (e.status !== 'awaiting') return null;
  if (all.length === 0) return <span className={cn('text-xs text-success', className)}>Без забележки</span>;
  return (
    <span className={cn('flex items-center gap-2 text-xs font-semibold', className)}>
      {errors > 0 && (
        <span className="flex items-center gap-1 text-destructive">
          <SeverityIcon severity="error" className="size-3.5" />
          {errors}
          <span className="sr-only">{errors === 1 ? 'грешка' : 'грешки'}</span>
        </span>
      )}
      {warnings > 0 && (
        <span className="flex items-center gap-1 text-warning">
          <SeverityIcon severity="warning" className="size-3.5" />
          {warnings}
          <span className="sr-only">{warnings === 1 ? 'предупреждение' : 'предупреждения'}</span>
        </span>
      )}
    </span>
  );
}

export function ProblemText({ p, className }: { readonly p: Problem; readonly className?: string }) {
  return (
    <p className={cn('flex items-start gap-1.5 text-sm', p.severity === 'error' ? 'text-destructive' : 'text-warning', className)}>
      <span className="flex h-lh items-center">
        <SeverityIcon severity={p.severity} />
      </span>
      <span>{p.text}</span>
    </p>
  );
}

/** The values the scan hesitates between, and „Вярно е“ for a warning. */
export function ProblemActions({ e, p }: { readonly e: Expense; readonly p: Problem }) {
  const field = p.field;
  if (p.rejectOnly === true) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {field !== null &&
        p.options?.map((option) => {
          const same = option === e.values[field];
          // A warning with the read value picked is checked; an error stays until the value changes.
          if (same && p.severity === 'error') return null;
          return (
            <Button key={option} size="sm" variant="outline" className="tabular-nums" onClick={() => (same ? actions.ack(e.id, p.id) : actions.setValue(e.id, field, option))}>
              {option}
            </Button>
          );
        })}
      {p.severity === 'warning' && p.options === undefined && (
        <Button size="sm" variant="outline" onClick={() => actions.ack(e.id, p.id)}>
          Вярно е
        </Button>
      )}
    </div>
  );
}

const SELECTS: Partial<Record<FieldId, readonly string[]>> = {
  kind: ['Фактура', 'Кредитно известие', 'Дебитно известие'],
  supplierCountry: ['България', 'Германия', 'Гърция', 'Румъния', 'Великобритания', 'САЩ'],
  currency: ['EUR', 'USD', 'GBP'],
};
const MONEY: readonly FieldId[] = ['base0', 'vat0', 'base1', 'vat1', 'total'];

interface FieldControlProps {
  readonly e: Expense;
  readonly field: FieldId;
  readonly id?: string;
  readonly onFocus?: (() => void) | undefined;
  readonly autoFocus?: boolean | undefined;
  readonly className?: string;
}

/** The control of one field, with a red edge for an error and a yellow one for a warning. */
export function FieldControl({ e, field, id, onFocus, autoFocus, className }: FieldControlProps) {
  const severity = severityOf(e, field);
  const edge = severity === 'warning' ? 'border-warning bg-warning-soft/40 hover:border-warning' : '';
  const disabled = e.status !== 'awaiting';
  const options = SELECTS[field];
  if (options !== undefined) {
    return (
      <select
        id={id}
        disabled={disabled}
        value={e.values[field]}
        onFocus={onFocus}
        onChange={(event) => actions.setValue(e.id, field, event.target.value)}
        className={cn('h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 text-lg outline-none hover:border-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 md:text-base', edge, className)}
      >
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    );
  }
  return (
    <Input
      id={id}
      disabled={disabled}
      autoFocus={autoFocus}
      value={e.values[field]}
      inputMode={MONEY.includes(field) ? 'decimal' : undefined}
      aria-invalid={severity === 'error' ? true : undefined}
      onFocus={onFocus}
      onChange={(event) => actions.setValue(e.id, field, event.target.value)}
      className={cn(MONEY.includes(field) && 'text-right tabular-nums', edge, className)}
    />
  );
}

export function severityOf(e: Expense, field: FieldId): Severity | null {
  const mine = problemsOf(e).filter((p) => p.field === field || (p.id === 'sum' && p.fields.includes(field) && field === 'total'));
  if (mine.some((p) => p.severity === 'error')) return 'error';
  return mine.length > 0 ? 'warning' : null;
}

/** „Отхвърли“ with the reasons of the glossary; `suggest` is the reason the scan points to. */
export function RejectButton({ e, onDone, size }: { readonly e: Expense; readonly onDone?: () => void; readonly size?: 'sm' | 'default' }) {
  const suggest = problemsOf(e).some((p) => p.rejectOnly === true) ? 'Не е на тази фирма' : null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size={size ?? 'default'}>
          Отхвърли
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {REJECT_REASONS.map((reason) => (
          <DropdownMenuItem
            key={reason}
            className={cn(reason === suggest && 'font-semibold')}
            onSelect={() => {
              actions.reject(e.id, reason);
              onDone?.();
            }}
          >
            {reason}
            {reason === suggest && <span className="ml-2 text-xs font-normal text-muted-foreground">предложено от AI</span>}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Why „Потвърди“ is off, or nothing. */
export function confirmBlock(e: Expense): string | null {
  const errors = problemsOf(e).filter((p) => p.severity === 'error');
  if (errors.length === 0) return null;
  if (errors.every((p) => p.rejectOnly === true)) return 'Този разход може само да се отхвърли.';
  return errors.length === 1 ? 'Оправи грешката, за да потвърдиш.' : `Оправи ${errors.length} грешки, за да потвърдиш.`;
}

// --- The picture of the document -------------------------------------------------------------------------------------

function useSize(ref: RefObject<HTMLElement | null>): { readonly w: number; readonly h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const read = () => setSize((old) => (old.w === el.offsetWidth && old.h === el.offsetHeight ? old : { w: el.offsetWidth, h: el.offsetHeight }));
    const observer = new ResizeObserver(read);
    observer.observe(el);
    read();
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

const PAPER_W = 640;

interface PaperProps {
  readonly e: Expense;
  readonly active?: FieldId | null | undefined;
  /** Every field the scan read is marked and can be clicked (the third variant). */
  readonly marks?: boolean | undefined;
  /** The tag with what the AI read, on a field with a problem where it differs from the picture. */
  readonly tags?: boolean | undefined;
  readonly onPick?: ((field: FieldId) => void) | undefined;
}

// The document as it is printed: the scan reads from here. A field is a <span data-field>, so the variants can light it,
// cut around it or put an editor at it.
function Paper({ e, active, marks = false, tags = false, onPick }: PaperProps) {
  const en = e.printed.lang === 'en';
  const photo = e.file.kind === 'photo';
  const t = e.truth;
  const scanned = e.status !== 'scanning';

  const mark = (field: FieldId, children: ReactNode, className?: string) => {
    const severity = scanned ? severityOf(e, field) : null;
    const smudge = e.printed.smudge?.field === field ? e.printed.smudge : undefined;
    return (
      <span
        data-field={field}
        role={onPick === undefined ? undefined : 'button'}
        onClick={onPick === undefined ? undefined : () => onPick(field)}
        className={cn(
          'relative -mx-1 rounded-sm px-1 py-0.5',
          onPick !== undefined && 'cursor-pointer',
          marks && scanned && 'outline-1 outline-dashed outline-sky-600/50',
          severity === 'warning' && 'bg-amber-200/80 outline-2 outline-amber-600 outline-solid',
          severity === 'error' && 'bg-red-200/80 outline-2 outline-red-600 outline-solid',
          active === field && 'outline-3 outline-primary outline-solid',
          className,
        )}
      >
        <span className={cn(smudge?.hard === true && 'rounded-sm bg-stone-400/60 text-transparent blur-[2px]', smudge?.hard === false && 'blur-[0.7px]')}>{children}</span>
        {/* What the AI put in the field, where it is not what the picture shows. */}
        {(marks || tags) && severity !== null && e.values[field] !== e.truth[field] && (
          <span className={cn('absolute top-full right-0 z-[1] mt-0.5 rounded-sm px-1 font-sans text-[10px] font-semibold whitespace-nowrap text-white', severity === 'error' ? 'bg-red-600' : 'bg-amber-600')}>
            AI: {e.values[field] === '' ? 'не се чете' : e.values[field]}
          </span>
        )}
      </span>
    );
  };

  return (
    <div className={cn('flex flex-col gap-5 p-9 font-serif text-[13px] leading-snug text-neutral-900', photo ? 'bg-[#f7f3ea]' : 'bg-white')} style={{ width: PAPER_W }}>
      <div className="flex justify-between gap-6">
        <div className="flex flex-col gap-1">
          {mark('supplierName', t.supplierName, 'text-[19px] font-bold')}
          {mark('supplierCountry', e.printed.address)}
          <span>
            {t.supplierEik !== '' && (
              <>
                {en ? 'Reg. No ' : 'ЕИК '}
                {mark('supplierEik', t.supplierEik)}
                {'  '}
              </>
            )}
            {t.supplierVat !== '' && (
              <>
                {en ? ' VAT ' : ' ДДС № '}
                {mark('supplierVat', t.supplierVat)}
              </>
            )}
          </span>
        </div>
        <div className="flex flex-col items-end gap-1 text-right">
          {mark('kind', en ? 'INVOICE' : t.kind.toLocaleUpperCase('bg'), 'text-[19px] font-bold tracking-wide')}
          <span>
            {en ? 'No ' : '№ '}
            {mark('number', t.number, 'font-semibold')}
          </span>
          <span>
            {en ? 'Date ' : 'Дата '}
            {mark('issuedOn', t.issuedOn)}
          </span>
          {!en && (
            <span>
              Дата на дан. събитие {mark('taxEventOn', t.taxEventOn)}
            </span>
          )}
        </div>
      </div>
      <div className="border-y border-neutral-400 py-2">
        <span className="text-neutral-500">{en ? 'Bill to: ' : 'Получател: '}</span>
        <b>{e.printed.recipient.name}</b>
        {en ? ', Bulgaria, VAT ' : ', ЕИК '}
        {en ? e.printed.recipient.vat : e.printed.recipient.eik}
        {!en && `, ДДС № ${e.printed.recipient.vat}`}
      </div>
      <table className="w-full">
        <thead>
          <tr className="border-b border-neutral-400 text-left text-neutral-500">
            <th className="py-1 font-normal">{en ? 'Description' : 'Описание'}</th>
            <th className="py-1 text-right font-normal">{en ? 'Qty' : 'К-во'}</th>
            <th className="py-1 text-right font-normal">{en ? 'Amount' : 'Сума'}</th>
          </tr>
        </thead>
        <tbody>
          {e.printed.items.map((item) => (
            <tr key={item.name} className="border-b border-neutral-200">
              <td className="py-1.5">{item.name}</td>
              <td className="py-1.5 text-right">{item.qty}</td>
              <td className="py-1.5 text-right">{item.sum}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="ml-auto flex w-72 flex-col gap-1.5">
        {e.rates.map((rate, i) => {
          const base: FieldId = i === 0 ? 'base0' : 'base1';
          const vat: FieldId = i === 0 ? 'vat0' : 'vat1';
          const reverse = rate === 'Обратно начисляване';
          return (
            <div key={rate} className="flex flex-col gap-1.5">
              <span className="flex justify-between gap-3">
                <span>{en ? 'Subtotal' : `Данъчна основа ${rate}`}</span>
                {mark(base, en ? t[base].replace(',', '.') : t[base])}
              </span>
              <span className="flex justify-between gap-3">
                <span>{reverse ? 'VAT (reverse charge)' : `ДДС ${rate}`}</span>
                {mark(vat, en ? t[vat].replace(',', '.') : t[vat])}
              </span>
            </div>
          );
        })}
        <span className="flex justify-between gap-3 border-t border-neutral-500 pt-1.5 text-[16px] font-bold">
          <span>{en ? 'Total' : 'Общо за плащане'}</span>
          <span>
            {mark('total', en ? t.total.replace(',', '.') : t.total)} {mark('currency', sign(t.currency))}
          </span>
        </span>
      </div>
      <p className="text-neutral-500">{e.printed.footer}</p>
    </div>
  );
}

interface DocViewProps extends PaperProps {
  readonly className?: string;
  /** Without the zoom button (a thumbnail). */
  readonly bare?: boolean;
  /** Drawn over the picture, in its own coordinates (the editor of the third variant). */
  readonly children?: ReactNode;
  readonly boxRef?: RefObject<HTMLDivElement | null>;
}

/** The whole picture, as wide as its place: a photo lies a little askew on a dark table, a PDF is a white page. */
export function DocView({ e, active, marks, tags, onPick, className, bare = false, children, boxRef }: DocViewProps) {
  const own = useRef<HTMLDivElement>(null);
  const box = boxRef ?? own;
  const fit = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(false);
  const { w } = useSize(fit);
  const { h } = useSize(paper);
  const scale = w / PAPER_W;
  const photo = e.file.kind === 'photo';

  // The field in hand comes into view inside the picture, never by scrolling the page.
  useEffect(() => {
    const scroller = box.current;
    const el = active == null ? null : paper.current?.querySelector(`[data-field="${active}"]`);
    if (scroller === null || el == null) return;
    const a = scroller.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    if (b.top < a.top || b.bottom > a.bottom) scroller.scrollTop += b.top - a.top - a.height / 2;
    if (b.left < a.left || b.right > a.right) scroller.scrollLeft += b.left - a.left - a.width / 2;
  }, [active, box, zoom]);

  return (
    <div ref={box} className={cn('relative overflow-auto rounded-2xl', photo ? 'bg-stone-700' : 'bg-chip', className)}>
      <div className={cn(bare ? 'p-1.5' : 'p-3 md:p-5', zoom && 'w-[190%]')}>
        <div ref={fit} className="relative w-full" style={{ height: h * scale }}>
          <div ref={paper} className="absolute top-0 left-0 origin-top-left shadow-lg" style={{ width: PAPER_W, transform: `scale(${scale})` }}>
            <div className={cn('relative overflow-hidden', photo && 'rotate-[-0.8deg]')}>
              <Paper e={e} active={active} marks={marks} tags={tags} onPick={onPick} />
              {e.status === 'scanning' && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-16 animate-[scan_1.6s_linear_infinite] bg-gradient-to-b from-transparent to-primary/40" />}
            </div>
          </div>
        </div>
      </div>
      {!bare && (
        <button
          type="button"
          onClick={() => setZoom(!zoom)}
          aria-label={zoom ? 'Намали' : 'Увеличи'}
          className="sticky bottom-2 left-full mr-2 mb-2 flex size-9 items-center justify-center rounded-full bg-black/70 text-white outline-none hover:bg-black focus-visible:ring-2 focus-visible:ring-ring"
        >
          {zoom ? <ZoomOut className="size-4" /> : <ZoomIn className="size-4" />}
        </button>
      )}
      {children}
      <style>{'@keyframes scan { from { transform: translateY(-4rem) } to { transform: translateY(60rem) } }'}</style>
    </div>
  );
}

interface DocCropProps {
  readonly e: Expense;
  readonly field: FieldId;
  readonly className?: string;
}

/** A cut of the picture around one field, at a size that can be read: the photo comes to the field. */
export function DocCrop({ e, field, className }: DocCropProps) {
  const box = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const { w, h } = useSize(box);
  const [at, setAt] = useState({ x: 0, y: 0 });
  const photo = e.file.kind === 'photo';

  useLayoutEffect(() => {
    const p = paper.current;
    const el = p?.querySelector(`[data-field="${field}"]`);
    if (p == null || el == null) return;
    const a = p.getBoundingClientRect();
    const b = el.getBoundingClientRect();
    const x = w / 2 - (b.left + b.width / 2 - a.left);
    setAt({ x: Math.min(0, Math.max(w - a.width, x)), y: h / 2 - (b.top + b.height / 2 - a.top) });
  }, [field, e.id, w, h]);

  return (
    <div ref={box} aria-hidden="true" className={cn('relative h-20 overflow-hidden rounded-xl', photo ? 'bg-stone-700' : 'bg-chip', className)}>
      <div ref={paper} className="absolute top-0 left-0" style={{ width: PAPER_W, transform: `translate(${at.x}px, ${at.y}px)` }}>
        <Paper e={e} active={field} />
      </div>
    </div>
  );
}

/** The label of a field with its control and its problems under it: the row of a form. */
export function FieldRow({ e, field, onFocus, crop = false }: { readonly e: Expense; readonly field: FieldId; readonly onFocus?: (() => void) | undefined; readonly crop?: boolean }) {
  const id = `f-${e.id}-${field}`;
  const mine = problemsOf(e).filter((p) => p.field === field);
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {labelOf(e, field)}
      </label>
      {crop && mine.length > 0 && <DocCrop e={e} field={field} />}
      <FieldControl e={e} field={field} id={id} onFocus={onFocus} />
      {e.status === 'awaiting' &&
        mine.map((p) => (
          <div key={p.id} className="flex flex-col gap-1.5">
            <ProblemText p={p} />
            <ProblemActions e={e} p={p} />
          </div>
        ))}
    </div>
  );
}
