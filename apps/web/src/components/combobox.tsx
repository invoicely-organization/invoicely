import { useEffect, useId, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent, type Ref } from 'react';
import { ChevronDownIcon, PlusIcon } from 'lucide-react';
import { Button } from './button';
import { Input } from './input';
import { cn } from './utils';
import { t } from '../i18n/t';

export interface ComboboxOption {
  readonly value: string;
  readonly label: string;
  readonly description?: string | undefined;
}

/** The first row of the list, always there while it is open: „+ Добави нов контрагент“ (INV-227 К1, К2, К8). */
export interface ComboboxAddRow {
  /** Its text for the text searched, e.g. „Нов: „Обучение по AI““; the text is empty at a click in an empty field. */
  readonly label: (query: string) => string;
  /** Said after it, quieter, e.g. „влиза в „Продукти и услуги“ при издаване“. */
  readonly note?: ((query: string) => string) | undefined;
  /** Chosen with the mouse or Enter, with the text searched. */
  readonly onSelect: (query: string) => void;
}

export interface ComboboxProps {
  readonly value: ComboboxOption | null;
  readonly onChange: (option: ComboboxOption | null) => void;
  /** Called 300 ms after the last letter; the previous call is aborted through `signal`. */
  readonly search: (query: string, signal?: AbortSignal) => Promise<readonly ComboboxOption[]>;
  /** "Добави нов" under "Няма резултати", with the text typed so far. */
  readonly onAddNew?: ((query: string) => void) | undefined;
  /** The text of that button when the list says what is added, e.g. „Добави нов контрагент“. */
  readonly addNewLabel?: string | undefined;
  /** The line of an empty search with the text typed, e.g. „Няма контрагент „999000113““; else „Няма резултати“. */
  readonly noResultsLabel?: ((query: string) => string) | undefined;
  /**
   * Free text: the field is the text itself (the line of a document), held by the form; a suggestion only fills it
   * through `onChange`, and an empty search says nothing. Without it the text is the label of the chosen option.
   */
  readonly text?: string | undefined;
  readonly onTextChange?: ((text: string) => void) | undefined;
  /** Said under the suggestions, e.g. what becomes of the text typed when none is chosen. */
  readonly hint?: string | undefined;
  /**
   * The list drops at a click in the field, before any letter, and at the arrows (INV-227 К1, К6, К8): with the text
   * typed, or all when the field is empty or shows the chosen option. Without it the list waits for a letter.
   */
  readonly listOnClick?: boolean | undefined;
  /** The first row of the list, in place of „Добави нов“ under „Няма резултати“. */
  readonly addRow?: ComboboxAddRow | undefined;
  /** Under the add row when the empty search finds nothing, e.g. „Още няма записани контрагенти“ (INV-227 К4, К9). */
  readonly emptyLabel?: string | undefined;
  readonly onBlur?: (() => void) | undefined;
  readonly name?: string | undefined;
  readonly placeholder?: string | undefined;
  readonly disabled?: boolean | undefined;
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | 'true' | 'false' | undefined;
  readonly 'aria-describedby'?: string | undefined;
  readonly className?: string | undefined;
  /** The text field; react-hook-form focuses it through `field.ref` (applyApiErrors with `shouldFocus`). */
  readonly ref?: Ref<HTMLInputElement> | undefined;
}

const DEBOUNCE_MS = 300;
const MAX_OPTIONS = 20;

// What the list shows, for the text searched (`query`).
type Results =
  | { readonly kind: 'closed' }
  // With the add row the list is open while the first answer comes (INV-227 К1).
  | { readonly kind: 'loading'; readonly query: string }
  | { readonly kind: 'options'; readonly options: readonly ComboboxOption[]; readonly query: string }
  | { readonly kind: 'none'; readonly query: string }
  | { readonly kind: 'failed'; readonly query: string };

// A field for a choice with search (WAI-ARIA combobox with a listbox): type, see up to 20 suggestions, choose with the
// arrows and Enter, or with the mouse; Esc closes the list. With `listOnClick` the list drops at a click, with `addRow`
// its first row adds a new one (INV-227).
export function Combobox(props: ComboboxProps) {
  const { value, onChange, search, onAddNew, onTextChange, addRow, listOnClick = false } = props;
  const freeText = onTextChange !== undefined;
  const listId = useId();
  const [ownText, setOwnText] = useState(value?.label ?? '');
  const text = freeText ? (props.text ?? '') : ownText;
  const setText = onTextChange ?? setOwnText;
  const [results, setResults] = useState<Results>({ kind: 'closed' });
  const [active, setActive] = useState(-1);
  const sent = useRef<ComboboxOption | null>(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef<AbortController | undefined>(undefined);

  // A value set from outside (reset, default) replaces the text; free text is the form's own.
  useEffect(() => {
    if (freeText || value?.value === sent.current?.value) return;
    sent.current = value;
    setOwnText(value?.label ?? '');
  }, [value, freeText]);

  useEffect(
    () => () => {
      clearTimeout(timer.current);
      request.current?.abort();
    },
    [],
  );

  const choose = (option: ComboboxOption | null) => {
    sent.current = option;
    onChange(option);
  };

  const close = () => {
    clearTimeout(timer.current);
    request.current?.abort();
    setResults({ kind: 'closed' });
    setActive(-1);
  };

  const runSearch = (query: string) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    // With the add row the list opens at once, with it alone until the answer; the options shown stay until then.
    if (addRow !== undefined) setResults((shown) => (shown.kind === 'options' ? shown : { kind: 'loading', query }));
    search(query, controller.signal).then(
      (found) => {
        if (controller.signal.aborted) return;
        // With the add row the list stays open with it alone.
        if (found.length > 0 || addRow !== undefined) setResults({ kind: 'options', options: found.slice(0, MAX_OPTIONS), query });
        else setResults(freeText ? { kind: 'closed' } : { kind: 'none', query });
        setActive(-1);
      },
      () => {
        if (!controller.signal.aborted) setResults({ kind: 'failed', query });
      },
    );
  };

  // INV-227 К1, К6: the list at once, for the text typed, or all of it when the field is empty or shows the choice; a
  // click after a failed search asks again.
  const openList = () => {
    if (!listOnClick || results.kind === 'options' || results.kind === 'loading') return;
    clearTimeout(timer.current);
    runSearch(!freeText && value !== null ? '' : text.trim());
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setText(next);
    if (value !== null) choose(null);
    clearTimeout(timer.current);
    if (next.trim() === '') {
      if (listOnClick) runSearch('');
      else close();
      return;
    }
    timer.current = setTimeout(() => runSearch(next.trim()), DEBOUNCE_MS);
  };

  const pick = (option: ComboboxOption) => {
    if (!freeText) setOwnText(option.label);
    choose(option);
    close();
  };

  const options = results.kind === 'options' ? results.options : [];
  const query = results.kind === 'closed' ? '' : results.query;
  // The list is open with options, and with the add row also while it loads and after a failed search (INV-227 К1).
  const expanded = results.kind === 'options' || (addRow !== undefined && (results.kind === 'loading' || results.kind === 'failed'));
  // The rows the arrows go through: the add row first, then the options.
  const addRows = addRow !== undefined && expanded ? 1 : 0;
  const rowCount = addRows + options.length;

  const selectAdd = () => {
    close();
    addRow?.onSelect(query);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (listOnClick && !expanded) {
        event.preventDefault();
        openList();
        return;
      }
      if (rowCount === 0) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a + step + rowCount) % rowCount);
    } else if (event.key === 'Enter') {
      if (active < 0 || active >= rowCount) return;
      event.preventDefault();
      const option = options[active - addRows];
      if (option === undefined) selectAdd();
      else pick(option);
    } else if (event.key === 'Escape' && results.kind !== 'closed') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  // The list closes when the focus leaves the combobox ("Добави нов" is inside it).
  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    close();
    props.onBlur?.();
  };

  const optionId = (i: number) => `${listId}-option-${String(i)}`;
  // What the list says under its rows: the search failed, nothing is saved yet, or nothing matches the text.
  let status: string | undefined;
  if (addRow !== undefined && results.kind === 'failed') status = t('form.searchFailed');
  else if (results.kind === 'options' && options.length === 0) status = query === '' ? props.emptyLabel : props.noResultsLabel?.(query);
  const chevron = listOnClick && value !== null;

  return (
    <div className="relative" onBlur={handleBlur}>
      <Input
        ref={props.ref}
        id={props.id}
        name={props.name}
        placeholder={props.placeholder}
        disabled={props.disabled}
        aria-invalid={props['aria-invalid']}
        aria-describedby={props['aria-describedby']}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={active >= 0 && active < rowCount ? optionId(active) : undefined}
        autoComplete="off"
        value={text}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onClick={openList}
        className={cn(chevron && 'pr-10', props.className)}
      />
      {chevron && (
        <ChevronDownIcon aria-hidden="true" className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground" />
      )}
      {expanded && (
        <div className="absolute top-full left-0 z-50 mt-1 flex max-h-80 w-full flex-col overflow-y-auto rounded-2xl border bg-popover p-2 text-popover-foreground shadow-lg">
          <ul id={listId} role="listbox" aria-label={t('form.suggestions')} className="flex flex-col">
            {addRow !== undefined && (
              <li
                id={optionId(0)}
                role="option"
                aria-selected={active === 0}
                onMouseDown={(e) => e.preventDefault()}
                onClick={selectAdd}
                className={cn(
                  'mb-1 flex cursor-pointer items-center gap-2 rounded-md border-b bg-muted px-2.5 py-2.5 text-base font-semibold',
                  active === 0 && 'ring-2 ring-ring',
                )}
              >
                <PlusIcon aria-hidden="true" className="size-4 shrink-0" />
                <span>
                  {addRow.label(query)}
                  {addRow.note !== undefined && <span className="text-sm font-normal text-muted-foreground">{` · ${addRow.note(query)}`}</span>}
                </span>
              </li>
            )}
            {options.map((option, i) => {
              const row = addRows + i;
              return (
                <li
                  key={option.value}
                  id={optionId(row)}
                  role="option"
                  aria-selected={row === active}
                  aria-label={option.description === undefined ? undefined : t('form.optionWithDetails', { label: option.label, details: option.description })}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(option)}
                  className={cn(
                    'flex cursor-pointer flex-wrap items-baseline justify-between gap-x-4 rounded-md px-2.5 py-2.5 text-base',
                    row === active ? 'bg-accent text-accent-foreground ring-2 ring-ring' : 'hover:bg-accent',
                  )}
                >
                  <span>{option.label}</span>
                  {option.description !== undefined && (
                    <>
                      {/* Not drawn in the flex row, but it keeps the two parts apart in the visible text, which must be a part of the name (axe label-content-name-mismatch). */}{' '}
                      <span className={cn('text-sm tabular-nums', row === active ? 'text-accent-foreground' : 'text-muted-foreground')}>
                        {option.description}
                      </span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          {status !== undefined && (
            <p role="status" className="px-2.5 py-1.5 text-muted-foreground">
              {status}
            </p>
          )}
          {props.hint !== undefined && <p className="mt-1 border-t px-2.5 pt-2 pb-1 text-sm text-muted-foreground">{props.hint}</p>}
        </div>
      )}
      {addRow === undefined && (results.kind === 'none' || results.kind === 'failed') && (
        <div className="absolute top-full left-0 z-50 mt-1 flex w-full flex-col gap-1 rounded-2xl border bg-popover p-2 text-base text-popover-foreground shadow-lg">
          <p role="status" className="px-2.5 py-1.5 text-muted-foreground">
            {results.kind === 'failed' ? t('form.searchFailed') : (props.noResultsLabel?.(text.trim()) ?? t('form.noResults'))}
          </p>
          {results.kind === 'none' && onAddNew !== undefined && (
            <div className="flex flex-col border-t pt-1">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const query = text.trim();
                  close();
                  onAddNew(query);
                }}
              >
                <PlusIcon aria-hidden="true" />
                {props.addNewLabel ?? t('form.addNew')}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
