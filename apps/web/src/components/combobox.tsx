import { useEffect, useId, useRef, useState, type ChangeEvent, type FocusEvent, type KeyboardEvent, type Ref } from 'react';
import { PlusIcon } from 'lucide-react';
import { Button } from './button';
import { Input } from './input';
import { cn } from './utils';
import { t } from '../i18n/t';

export interface ComboboxOption {
  readonly value: string;
  readonly label: string;
  readonly description?: string | undefined;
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
  readonly onBlur?: (() => void) | undefined;
  readonly name?: string | undefined;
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

type Results =
  | { readonly kind: 'closed' }
  | { readonly kind: 'options'; readonly options: readonly ComboboxOption[] }
  | { readonly kind: 'none' }
  | { readonly kind: 'failed' };

// A field for a choice with search (WAI-ARIA combobox with a listbox): type, see up to 20 suggestions, choose with the
// arrows and Enter, or with the mouse; Esc closes the list.
export function Combobox(props: ComboboxProps) {
  const { value, onChange, search, onAddNew } = props;
  const listId = useId();
  const [text, setText] = useState(value?.label ?? '');
  const [results, setResults] = useState<Results>({ kind: 'closed' });
  const [active, setActive] = useState(-1);
  const sent = useRef<ComboboxOption | null>(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef<AbortController | undefined>(undefined);

  // A value set from outside (reset, default) replaces the text.
  useEffect(() => {
    if (value?.value === sent.current?.value) return;
    sent.current = value;
    setText(value?.label ?? '');
  }, [value]);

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
    search(query, controller.signal).then(
      (found) => {
        if (controller.signal.aborted) return;
        setResults(found.length === 0 ? { kind: 'none' } : { kind: 'options', options: found.slice(0, MAX_OPTIONS) });
        setActive(-1);
      },
      () => {
        if (!controller.signal.aborted) setResults({ kind: 'failed' });
      },
    );
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setText(next);
    if (value !== null) choose(null);
    clearTimeout(timer.current);
    if (next.trim() === '') {
      close();
      return;
    }
    timer.current = setTimeout(() => runSearch(next.trim()), DEBOUNCE_MS);
  };

  const pick = (option: ComboboxOption) => {
    setText(option.label);
    choose(option);
    close();
  };

  const options = results.kind === 'options' ? results.options : [];

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length === 0) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a + step + options.length) % options.length);
    } else if (event.key === 'Enter') {
      const option = options[active];
      if (option !== undefined) {
        event.preventDefault();
        pick(option);
      }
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
  const expanded = results.kind === 'options';
  const activeOption = options[active];

  return (
    <div className="relative" onBlur={handleBlur}>
      <Input
        ref={props.ref}
        id={props.id}
        name={props.name}
        disabled={props.disabled}
        aria-invalid={props['aria-invalid']}
        aria-describedby={props['aria-describedby']}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={expanded ? listId : undefined}
        aria-activedescendant={activeOption === undefined ? undefined : optionId(active)}
        autoComplete="off"
        value={text}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        className={props.className}
      />
      {expanded && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('form.suggestions')}
          className="absolute top-full left-0 z-50 mt-1 flex max-h-80 w-full flex-col overflow-y-auto rounded-2xl border bg-popover p-2 text-popover-foreground shadow-lg"
        >
          {options.map((option, i) => (
            <li
              key={option.value}
              id={optionId(i)}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(option)}
              className={cn(
                'flex cursor-pointer flex-col rounded-md px-2.5 py-2.5 text-base',
                i === active ? 'bg-accent text-accent-foreground ring-2 ring-ring' : 'hover:bg-accent',
              )}
            >
              <span>{option.label}</span>
              {option.description !== undefined && (
                <span className={cn('text-xs', i === active ? 'text-accent-foreground' : 'text-muted-foreground')}>
                  {option.description}
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {(results.kind === 'none' || results.kind === 'failed') && (
        <div className="absolute top-full left-0 z-50 mt-1 flex w-full flex-col gap-1 rounded-2xl border bg-popover p-2 text-base text-popover-foreground shadow-lg">
          <p role="status" className="px-2.5 py-1.5 text-muted-foreground">
            {results.kind === 'none' ? t('form.noResults') : t('form.searchFailed')}
          </p>
          {results.kind === 'none' && onAddNew !== undefined && (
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
          )}
        </div>
      )}
    </div>
  );
}
