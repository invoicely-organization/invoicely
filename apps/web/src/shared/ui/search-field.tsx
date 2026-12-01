import * as React from 'react';
import { Search, X } from 'lucide-react';
import { cn } from './utils';

// How long the field waits after the last letter before it searches (INV-215 К8; the same number INV-109 asked of its
// SearchInput, which this field replaces).
const SEARCH_DELAY_MS = 300;

// The search field of the prototype (the HTML prototype `.search`; А1 „Търси фирма или ЕИК“, Д1 „Търси документ“): a
// white pill with a magnifier on the left and, while there is text, a clear button on the right. The one search field
// of the app. It searches SEARCH_DELAY_MS after the last letter; the clear button and Esc empty it, search at once with
// "" and keep the focus in the field. It has no texts of its own: `label` is the hint in the field and its name for a
// screen reader, `clearLabel` the name of the clear button. In focus its outline turns dark. On a phone the text is
// 16px, so that iOS does not zoom in; 300px wide on a wider screen, unless `className` says otherwise.
interface SearchFieldProps {
  readonly label: string;
  readonly clearLabel: string;
  readonly onSearch: (text: string) => void;
  readonly defaultValue?: string;
  readonly className?: string;
}

function SearchField({ label, clearLabel, onSearch, defaultValue = '', className }: SearchFieldProps) {
  const [text, setText] = React.useState(defaultValue);
  const input = React.useRef<HTMLInputElement>(null);
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);
  // The latest onSearch, so that a search already waiting calls the one of the last render.
  const search = React.useRef(onSearch);
  React.useLayoutEffect(() => {
    search.current = onSearch;
  });

  React.useEffect(() => () => clearTimeout(timer.current), []);

  const change = (next: string) => {
    setText(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => search.current(next), SEARCH_DELAY_MS);
  };

  const clear = () => {
    clearTimeout(timer.current);
    setText('');
    search.current('');
    input.current?.focus();
  };

  return (
    <div
      data-slot="search-field"
      className={cn(
        'flex h-10 w-full items-center gap-2 rounded-full bg-background pr-1.5 pl-3.5 text-muted-foreground focus-within:inset-shadow-line-strong md:w-75',
        className,
      )}
    >
      <Search aria-hidden="true" className="size-4 shrink-0" />
      <input
        ref={input}
        type="search"
        value={text}
        placeholder={label}
        aria-label={label}
        autoComplete="off"
        className="h-full min-w-0 flex-1 bg-transparent pr-2 text-lg text-foreground outline-none placeholder:text-muted-foreground md:text-base"
        onChange={(event) => change(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || text === '') return;
          event.preventDefault();
          clear();
        }}
      />
      {text === '' ? null : (
        <button
          type="button"
          aria-label={clearLabel}
          className="flex size-7 shrink-0 items-center justify-center rounded-full text-foreground outline-none hover:bg-secondary focus-visible:ring-2 focus-visible:ring-ring"
          onClick={clear}
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
  );
}

export { SearchField };
export type { SearchFieldProps };
