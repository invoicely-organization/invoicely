import { type ReactElement, useState } from 'react';
import { CircleAlert, Plus, Trash2, TriangleAlert } from 'lucide-react';
import { EURO, EXPENSE_CURRENCIES, EXPENSE_KINDS, EXPENSE_LINES_MAX } from '@invoicely/shared';
import { AiLine } from '../../components/ai-line';
import { Button } from '../../components/button';
import { Combobox } from '../../components/combobox';
import { CurrencySelect } from '../../components/currency-select';
import { DateInput } from '../../components/date-input';
import { fieldId } from '../../components/form-field';
import { IconButton } from '../../components/icon-button';
import { Input } from '../../components/input';
import { Label } from '../../components/label';
import { MoneyInput } from '../../components/money-input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { cn } from '../../components/utils';
import { EU_COUNTRIES_ABROAD, NON_EU_COUNTRIES, countryName } from '../../helpers/countries';
import { formatDate } from '../../helpers/date';
import { formatMoney } from '../../helpers/money';
import { t, type TextKey } from '../../i18n/t';
import type { Expense, ExpenseProblem, ExpenseValues } from '../../services/expenses';
import type { VatTreatment } from '../../services/vat-treatments';
import { formatFxRate } from '../invoices/invoice-values';
import type { ExpenseForm as Form } from './use-expense-form';

// The form of an expense in its drawer (the approved prototype, `ReviewPanel` of variant 4): one sentence of how much
// is flagged, a short list that leads to the flagged fields, then the three groups „Доставчик“, „Документ“ and „Суми“.
// Two things stand apart so the form stays calm: the address of the supplier is shown only while the supplier is not a
// counterparty yet (the confirmation adds it with that address), and the recipient the document prints is one line,
// opened into its three fields when it is flagged or the person asks.
// An error or a warning stands under its field; „Вярно е“ takes a warning off. Everything flagged comes from the api:
// nothing is checked here. The sums are typed as printed and never worked out.

const ADDRESS_FIELDS = ['supplierStreet', 'supplierStreetNumber', 'supplierCity', 'supplierPostalCode', 'supplierRegion'] as const;
const RECIPIENT_FIELDS = ['recipientName', 'recipientEik', 'recipientVatNumber'] as const;
type TextField = 'supplierName' | 'supplierEik' | 'supplierVatNumber' | 'supplierIban' | 'number' | 'description' | 'correctedNumber' | (typeof ADDRESS_FIELDS)[number] | (typeof RECIPIENT_FIELDS)[number];
type DateField = 'issueDate' | 'taxEventDate' | 'receivedDate' | 'dueDate' | 'correctedIssueDate';

const LABELS: Readonly<Record<string, TextKey>> = {
  supplierName: 'expenses.field.supplierName',
  supplierEik: 'expenses.field.supplierEik',
  supplierVatNumber: 'expenses.field.supplierVatNumber',
  supplierCountry: 'expenses.field.supplierCountry',
  supplierIban: 'expenses.field.supplierIban',
  supplierStreet: 'expenses.field.supplierStreet',
  supplierStreetNumber: 'expenses.field.supplierStreetNumber',
  supplierCity: 'expenses.field.supplierCity',
  supplierPostalCode: 'expenses.field.supplierPostalCode',
  supplierRegion: 'expenses.field.supplierRegion',
  recipientName: 'expenses.field.recipientName',
  recipientEik: 'expenses.field.recipientEik',
  recipientVatNumber: 'expenses.field.recipientVatNumber',
  kind: 'expenses.field.kind',
  number: 'expenses.field.number',
  issueDate: 'expenses.field.issueDate',
  taxEventDate: 'expenses.field.taxEventDate',
  receivedDate: 'expenses.field.receivedDate',
  dueDate: 'expenses.field.dueDate',
  description: 'expenses.field.description',
  correctedNumber: 'expenses.field.correctedNumber',
  correctedIssueDate: 'expenses.field.correctedIssueDate',
  currency: 'expenses.field.currency',
  gross: 'expenses.field.gross',
  lines: 'expenses.field.lines',
};
const LINE_PART: Readonly<Record<string, TextKey>> = { treatment: 'expenses.field.lineTreatment', net: 'expenses.field.lineNet', vat: 'expenses.field.lineVat' };

/** The name of a field as a person reads it: „Номер“, „ДДС · ред 2“. */
export function fieldLabel(field: string): string {
  const line = /^line-(\d+)-(treatment|net|vat)$/.exec(field);
  if (line !== null) return t('expenses.field.ofLine', { field: t(LINE_PART[line[2] ?? ''] ?? 'expenses.field.lines'), n: Number(line[1]) + 1 });
  const key = LABELS[field];
  return key === undefined ? field : t(key);
}

const domId = (field: string): string => fieldId(`expense-${field}`);

/** Brings a field of the form in sight and puts the person in it: from the list of the flagged, or from its place on the picture. */
export function focusExpenseField(field: string): void {
  const element = document.getElementById(domId(field));
  if (element === null) return;
  // Only the form scrolls: `scrollIntoView` would also push up the drawer itself for a field at the end of the form,
  // which cannot reach the middle.
  let scroller = element.parentElement;
  while (scroller !== null && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
  if (scroller !== null) {
    const room = scroller.getBoundingClientRect();
    const place = element.getBoundingClientRect();
    scroller.scrollTop += place.top - room.top - (room.height - place.height) / 2;
  }
  element.focus({ preventScroll: true });
}

/** The field of the form an element is of (the element a person entered); null: none. */
export function expenseFieldOf(element: Element): string | null {
  return element.closest('[data-expense-field]')?.getAttribute('data-expense-field') ?? null;
}

function SeverityIcon({ severity }: { readonly severity: ExpenseProblem['severity'] }) {
  const Icon = severity === 'error' ? CircleAlert : TriangleAlert;
  return (
    <span className="flex h-lh shrink-0 items-center">
      <Icon aria-hidden="true" className={cn('size-4', severity === 'error' ? 'text-destructive' : 'text-warning')} />
      <span className="sr-only">{t(severity === 'error' ? 'expenses.drawer.error' : 'expenses.drawer.warning')}</span>
    </span>
  );
}

interface ProblemActions {
  readonly onDismiss: (problemId: string) => void;
  readonly onOpenExpense: (expenseId: string) => void;
  /** Of a field with values to choose from (the scan hesitates, or a new scan read another one): the person takes one. */
  readonly onPick?: ((value: string, problem: ExpenseProblem) => void) | undefined;
}

// One flagged thing: what is not right, and what the person can do about it here.
function ProblemText({ problem, id, onDismiss, onOpenExpense, onPick }: ProblemActions & { readonly problem: ExpenseProblem; readonly id?: string }) {
  return (
    <div id={id} className="flex items-start gap-2 text-sm">
      <SeverityIcon severity={problem.severity} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cn('min-w-0 wrap-break-word', problem.severity === 'error' ? 'text-destructive' : 'text-foreground')}>{problem.text}</span>
        {onPick !== undefined &&
          problem.options?.map((option, at) => (
            // What is shown is how a person reads the value; what is taken is the value as the form holds it.
            <Button key={option} type="button" variant="outline" size="sm" onClick={() => onPick(problem.values?.[at] ?? option, problem)}>
              {option}
            </Button>
          ))}
        {problem.expenseId !== undefined && (
          <Button type="button" variant="link" size="inline" className="text-sm" onClick={() => onOpenExpense(problem.expenseId ?? '')}>
            {t('expenses.drawer.openOther')}
          </Button>
        )}
        {problem.severity === 'warning' && (
          <Button type="button" variant="outline" size="sm" onClick={() => onDismiss(problem.id)}>
            {t('expenses.drawer.correct')}
          </Button>
        )}
      </div>
    </div>
  );
}

interface FieldChildProps {
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

// A field of the form with its label and, under it, what is flagged on it.
function Field({
  field,
  problems,
  actions,
  className,
  hideLabel = false,
  problemsApart = false,
  hint,
  children,
}: {
  readonly field: string;
  /** A quiet line under the field: where its value came from. */
  readonly hint?: string | undefined;
  readonly problems: readonly ExpenseProblem[];
  readonly actions: ProblemActions;
  readonly className?: string;
  /** In a row of the lines by rate, under a head that names the columns: the label is only for a screen reader from sm up. */
  readonly hideLabel?: boolean;
  /** The fields of a line by rate are narrow: what is flagged on them stands under the whole line (FieldProblems). */
  readonly problemsApart?: boolean;
  readonly children: (props: FieldChildProps) => ReactElement;
}) {
  const id = domId(field);
  const own = problems.filter((p) => p.field === field);
  return (
    <div data-expense-field={field} className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <Label htmlFor={id} className={hideLabel ? 'sm:sr-only' : undefined}>
        {fieldLabel(field)}
      </Label>
      {children({
        id,
        'aria-invalid': own.some((p) => p.severity === 'error') ? true : undefined,
        'aria-describedby': own.length === 0 ? undefined : own.map((_, at) => `${id}-problem-${at}`).join(' '),
      })}
      {hint !== undefined && <p className="text-xs text-muted-foreground">{hint}</p>}
      {!problemsApart && <FieldProblems field={field} problems={problems} actions={actions} />}
    </div>
  );
}

// What is flagged on a field, under it; the ids are those the field points to.
function FieldProblems({ field, problems, actions }: { readonly field: string; readonly problems: readonly ExpenseProblem[]; readonly actions: ProblemActions }) {
  const id = domId(field);
  return problems.filter((p) => p.field === field).map((problem, at) => <ProblemText key={problem.id} id={`${id}-problem-${at}`} problem={problem} {...actions} />);
}

function Group({ title, children }: { readonly title: string; readonly children: React.ReactNode }) {
  return (
    <fieldset className="flex min-w-0 flex-col gap-3">
      <legend className="mb-3 text-xs font-semibold tracking-label text-muted-foreground uppercase">{title}</legend>
      {children}
    </fieldset>
  );
}

const ALL_COUNTRIES = [{ code: 'BG', name: countryName('BG') }, ...EU_COUNTRIES_ABROAD, ...NON_EU_COUNTRIES];
function searchCountries(query: string) {
  const typed = query.trim().toLocaleLowerCase('bg');
  return Promise.resolve(ALL_COUNTRIES.filter((c) => c.name.toLocaleLowerCase('bg').includes(typed)).map((c) => ({ value: c.code, label: c.name })));
}

/** How many errors and warnings, as a person reads it: „2 грешки и 1 предупреждение“. */
export function countsText(problems: readonly ExpenseProblem[]): string {
  const errors = problems.filter((p) => p.severity === 'error').length;
  const warnings = problems.length - errors;
  return [errors > 0 ? t('expenses.errorsCount', { n: errors }) : null, warnings > 0 ? t('expenses.warningsCount', { n: warnings }) : null].filter((part) => part !== null).join(t('expenses.drawer.and'));
}

interface ExpenseFormProps {
  readonly form: Form;
  readonly treatments: readonly VatTreatment[];
  readonly onOpenExpense: (expenseId: string) => void;
  /** Of an expense that no longer awaits a confirmation: the fields are only read, and nothing flagged is shown. */
  readonly readOnly?: boolean;
}

export function ExpenseFormFields({ form, treatments, onOpenExpense, readOnly = false }: ExpenseFormProps) {
  const { values, saved, change } = form;
  const problems: readonly ExpenseProblem[] = readOnly ? [] : saved.problems;
  const setLine = (place: number, patch: Partial<ExpenseValues['lines'][number]>) => change({ lines: values.lines.map((line, at) => (at === place ? { ...line, ...patch } : line)) });
  // One of the values of a warning is taken: it goes into its field as the form holds it (a sum in cents). The value
  // the field has already is „Вярно е“: the warning is answered and nothing changes.
  const pick = (value: string, problem: ExpenseProblem): void => {
    const field = problem.field ?? '';
    const line = /^line-(\d+)-(net|vat)$/.exec(field);
    const place = Number(line?.[1]);
    let now: string | number | null | undefined;
    if (line !== null) now = values.lines[place]?.[line[2] === 'net' ? 'netCents' : 'vatCents'];
    else if (field === 'gross') now = values.grossCents;
    else if (field in values && field !== 'lines') now = values[field as Exclude<keyof ExpenseValues, 'lines'>];
    else return;
    if (String(now ?? '') === value) form.dismiss(problem.id);
    else if (line !== null) setLine(place, line[2] === 'net' ? { netCents: Number(value) } : { vatCents: Number(value) });
    else if (field === 'gross') change({ grossCents: Number(value) });
    else change({ [field]: value });
  };
  const actions: ProblemActions = { onDismiss: form.dismiss, onOpenExpense, ...(readOnly ? {} : { onPick: pick }) };
  const general = problems.filter((p) => p.field === null);
  const listed = problems.filter((p) => p.field !== null);

  const text = (field: TextField, more: { className?: string; inputMode?: 'numeric' } = {}) => (
    <Field
      field={field}
      problems={problems}
      actions={actions}
      // An ЕИК nobody read or typed: the api took it from the VAT number, and the field says so while it is that value.
      hint={(field === 'supplierEik' || field === 'recipientEik') && saved.eikFromVatNumber.includes(field) && values[field] === saved[field] ? t('expenses.drawer.eikFromVatNumber') : undefined}
      {...(more.className === undefined ? {} : { className: more.className })}
    >
      {(props) => <Input {...props} inputMode={more.inputMode} autoComplete="off" value={values[field] ?? ''} onChange={(event) => change({ [field]: event.target.value === '' ? null : event.target.value })} />}
    </Field>
  );
  const date = (field: DateField) => (
    <Field field={field} problems={problems} actions={actions}>
      {(props) => <DateInput {...props} value={values[field]} onChange={(value) => change({ [field]: value })} />}
    </Field>
  );
  const flaggedAt = (fields: readonly string[]): boolean => problems.some((p) => p.field !== null && fields.includes(p.field));
  // The address goes to the counterparty the confirmation adds: it is shown while there is no counterparty yet, so
  // nothing is written into one unseen. A supplier the company has keeps its own address, and the form shows none.
  const showAddress = flaggedAt(ADDRESS_FIELDS) || (!readOnly && saved.supplierCheck?.counterpartyId == null);
  // The recipient as printed: one line; its fields when it is flagged or the person opened them (and they stay open).
  const [recipientOpened, setRecipientOpened] = useState(false);
  const recipientFlagged = flaggedAt(RECIPIENT_FIELDS);
  const recipientOpen = !readOnly && (recipientOpened || recipientFlagged);
  if (recipientFlagged && !recipientOpened) setRecipientOpened(true);
  const recipientWho = [
    saved.recipientName,
    saved.recipientEik === null ? null : t('expenses.drawer.eikShort', { eik: saved.recipientEik }),
    saved.recipientEik !== null || saved.recipientVatNumber === null ? null : t('expenses.drawer.vatShort', { vatNumber: saved.recipientVatNumber }),
  ].filter((part) => part !== null);
  const unused = treatments.filter((treatment) => !values.lines.some((line) => line.vatTreatmentId === treatment.id));
  const country = values.supplierCountry;
  const isNote = values.kind === 'credit_note' || values.kind === 'debit_note';

  return (
    <fieldset disabled={readOnly} className="flex min-w-0 flex-col gap-5 disabled:**:disabled:opacity-100">
      {!readOnly && <AiLine>{problems.length === 0 ? t('expenses.drawer.nothingFlagged') : t('expenses.drawer.flagged', { counts: countsText(problems) })}</AiLine>}
      {listed.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-xl bg-secondary p-2" aria-label={t('expenses.drawer.flaggedList')}>
          {listed.map((problem) => (
            <li key={problem.id}>
              <button
                type="button"
                onClick={() => focusExpenseField(problem.field ?? '')}
                className="flex w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
              >
                <SeverityIcon severity={problem.severity} />
                <span className="min-w-0 wrap-break-word">
                  <span className="font-semibold">{fieldLabel(problem.field ?? '')}</span>
                  <span className="text-muted-foreground"> · {problem.text}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {general.map((problem) => (
        <div key={problem.id} className={cn('rounded-xl p-3', problem.severity === 'error' ? 'bg-destructive-soft' : 'bg-secondary')}>
          <ProblemText problem={problem} {...actions} />
        </div>
      ))}

      <Group title={t('expenses.group.supplier')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {text('supplierName', { className: 'sm:col-span-2' })}
          {text('supplierEik', { inputMode: 'numeric' })}
          {text('supplierVatNumber')}
          <Field field="supplierCountry" problems={problems} actions={actions}>
            {(props) => (
              <Combobox
                {...props}
                value={country === null ? null : { value: country, label: countryName(country) }}
                onChange={(option) => change({ supplierCountry: option?.value ?? null })}
                search={searchCountries}
                listOnClick
              />
            )}
          </Field>
          {text('supplierIban')}
        </div>
        {showAddress && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <p className="text-sm font-semibold">{t('expenses.drawer.supplierAddress')}</p>
              <p className="text-xs text-muted-foreground">{t('expenses.drawer.supplierAddressHint')}</p>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
              {text('supplierStreet', { className: 'col-span-2 sm:col-span-4' })}
              {text('supplierStreetNumber', { className: 'sm:col-span-2' })}
              {text('supplierPostalCode', { className: 'sm:col-span-2' })}
              {text('supplierCity', { className: 'sm:col-span-2' })}
              {text('supplierRegion', { className: 'sm:col-span-2' })}
            </div>
          </div>
        )}
        {!readOnly && saved.supplierCheck !== null && (
          <p role="status" className={cn('text-xs', saved.supplierCheck.tone === 'warning' ? 'text-foreground' : 'text-muted-foreground')}>
            {t('expenses.drawer.supplierCheck', { text: saved.supplierCheck.text })}
          </p>
        )}
      </Group>

      {recipientOpen ? (
        <Group title={t('expenses.group.recipient')}>
          <p className="-mt-1 text-xs text-muted-foreground">{t('expenses.drawer.recipientHint')}</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {text('recipientName', { className: 'sm:col-span-2' })}
            {text('recipientEik', { inputMode: 'numeric' })}
            {text('recipientVatNumber')}
          </div>
        </Group>
      ) : (
        recipientWho.length > 0 && (
          <p className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            <span className="min-w-0 wrap-break-word">{t('expenses.drawer.recipientLine', { who: recipientWho.join(', ') })}</span>
            {!readOnly && (
              <Button type="button" variant="link" size="inline" className="text-sm" onClick={() => setRecipientOpened(true)}>
                {t('expenses.drawer.recipientChange')}
              </Button>
            )}
          </p>
        )
      )}

      <Group title={t('expenses.group.document')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field field="kind" problems={problems} actions={actions}>
            {(props) => (
              // No kind: none is read or chosen yet, and none is assumed.
              <Select value={values.kind ?? ''} onValueChange={(kind) => change({ kind: EXPENSE_KINDS.find((one) => one === kind) ?? values.kind })}>
                <SelectTrigger {...props}>
                  <SelectValue placeholder={t('expenses.drawer.choose')} />
                </SelectTrigger>
                <SelectContent>
                  {EXPENSE_KINDS.map((kind) => (
                    <SelectItem key={kind} value={kind}>
                      {t(`sales.kind.${kind}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </Field>
          {text('number')}
          {date('issueDate')}
          {date('taxEventDate')}
          {date('receivedDate')}
          {date('dueDate')}
          {isNote && text('correctedNumber')}
          {isNote && date('correctedIssueDate')}
          {text('description', { className: 'sm:col-span-2' })}
        </div>
      </Group>

      <Group title={t('expenses.group.sums')}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field field="currency" problems={problems} actions={actions}>
            {(props) => <CurrencySelect {...props} value={values.currency} currencies={EXPENSE_CURRENCIES} placeholder={t('expenses.drawer.choose')} onChange={(currency) => change({ currency })} />}
          </Field>
        </div>
        <div id={domId('lines')} tabIndex={-1} className="flex flex-col gap-3 outline-none">
          {values.lines.length > 0 && (
            <div aria-hidden="true" className="grid grid-cols-7 gap-2 pr-12 text-sm font-semibold text-muted-foreground max-sm:hidden">
              <span className="col-span-3">{t('expenses.field.lineTreatment')}</span>
              <span className="col-span-2">{t('expenses.field.lineNet')}</span>
              <span className="col-span-2">{t('expenses.field.lineVat')}</span>
            </div>
          )}
          {values.lines.map((line, place) => (
            // The place is the key: a line has no name of its own, and its rate is changed in place.
            <div key={place} className="flex flex-col gap-1.5">
              <div className="flex items-start gap-2">
              <div className="grid min-w-0 flex-1 grid-cols-2 items-start gap-2 sm:grid-cols-7">
              <Field field={`line-${place}-treatment`} problems={problems} actions={actions} hideLabel problemsApart className="col-span-2 sm:col-span-3">
                {(props) => (
                  <Select value={line.vatTreatmentId} onValueChange={(vatTreatmentId) => setLine(place, { vatTreatmentId })}>
                    <SelectTrigger {...props}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {treatments
                        .filter((treatment) => treatment.id === line.vatTreatmentId || unused.includes(treatment))
                        .map((treatment) => (
                          <SelectItem key={treatment.id} value={treatment.id}>
                            {treatment.title}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                )}
              </Field>
              <Field field={`line-${place}-net`} problems={problems} actions={actions} hideLabel problemsApart className="sm:col-span-2">
                {(props) => <MoneyInput {...props} allowNegative value={line.netCents} onChange={(netCents) => setLine(place, { netCents })} />}
              </Field>
              <Field field={`line-${place}-vat`} problems={problems} actions={actions} hideLabel problemsApart className="sm:col-span-2">
                {(props) => <MoneyInput {...props} allowNegative value={line.vatCents} onChange={(vatCents) => setLine(place, { vatCents })} />}
              </Field>
              </div>
              {!readOnly && (
                <IconButton
                  tone="secondary"
                  icon={Trash2}
                  label={t('expenses.drawer.removeLine', { n: place + 1 })}
                  className="shrink-0 max-sm:mt-5.5"
                  onClick={() => change({ lines: values.lines.filter((_, at) => at !== place) })}
                />
              )}
              </div>
              {(['treatment', 'net', 'vat'] as const).map((part) => (
                <FieldProblems key={part} field={`line-${place}-${part}`} problems={problems} actions={actions} />
              ))}
            </div>
          ))}
          {problems
            .filter((p) => p.field === 'lines')
            .map((problem) => (
              <ProblemText key={problem.id} problem={problem} {...actions} />
            ))}
          {!readOnly && values.lines.length < EXPENSE_LINES_MAX && unused[0] !== undefined && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start"
              onClick={() => change({ lines: [...values.lines, { vatTreatmentId: unused[0]?.id ?? '', netCents: null, vatCents: null }] })}
            >
              <Plus aria-hidden="true" />
              {t('expenses.drawer.addLine')}
            </Button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field field="gross" problems={problems} actions={actions} className="sm:col-start-2">
            {(props) => <MoneyInput {...props} allowNegative value={values.grossCents} onChange={(grossCents) => change({ grossCents })} />}
          </Field>
        </div>
        {saved.euro !== null && (
          <p role="status" className="text-sm text-muted-foreground sm:text-right">
            {/* The lev has its fixed rate on every date: no day of the ECB is named. */}
            {saved.euro.fixed
              ? t('expenses.drawer.euroFixed', { sum: formatMoney(saved.euro.grossEurCents, EURO), rate: formatFxRate(saved.euro.rate) })
              : t('expenses.drawer.euro', { sum: formatMoney(saved.euro.grossEurCents, EURO), rate: formatFxRate(saved.euro.rate), date: formatDate(saved.euro.rateDate) })}
          </p>
        )}
      </Group>
    </fieldset>
  );
}

/** What stops „Потвърди“, said next to it: how many errors remain, or that only a rejection is left. Null: nothing. */
export function confirmBlock(expense: Pick<Expense, 'problems'>): string | null {
  const errors = expense.problems.filter((p) => p.severity === 'error');
  if (errors.some((p) => p.rejectOnly === true)) return t('expenses.drawer.rejectOnly');
  return errors.length === 0 ? null : t('expenses.drawer.errorsLeft', { n: errors.length });
}
