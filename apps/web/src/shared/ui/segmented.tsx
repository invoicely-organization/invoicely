import * as React from 'react';
import { cn } from './utils';

// The segmented control of the prototype (invoicly-ui Segmented; the HTML prototype `.seg` and `.tabs`): one pill of two
// or three parts. `default` is a white pill whose chosen part is black (С3 „Разход“ / „Приход“): a group of buttons
// with aria-pressed, each in the order of Tab. `tabs` is on grey with the chosen part white and raised: a tablist
// whose arrows move the choice and the focus (ArrowLeft, ArrowRight from the last to the first and back, Home, End,
// skipping a disabled part); only the chosen tab is in the order of Tab. `wide` stretches it to its container with
// equal parts. On a phone a part is 40px high (a touch target).
interface SegmentedOption<T extends string> {
  readonly value: T;
  readonly label: string;
  readonly disabled?: boolean;
}

interface SegmentedProps<T extends string> {
  readonly options: readonly SegmentedOption<T>[];
  readonly value: T;
  readonly onValueChange: (value: T) => void;
  // The name of the group (or of the tablist) for a screen reader.
  readonly label: string;
  readonly variant?: 'default' | 'tabs';
  readonly wide?: boolean;
  readonly disabled?: boolean;
  // Tabs only: the id of the tabpanel the tab of `value` controls.
  readonly panelId?: (value: T) => string;
  readonly className?: string;
}

const KEY_STEP: Readonly<Record<string, (index: number, count: number) => number>> = {
  ArrowRight: (i, n) => (i + 1) % n,
  ArrowLeft: (i, n) => (i - 1 + n) % n,
  Home: () => 0,
  End: (_, n) => n - 1,
};

function Segmented<T extends string>({
  options,
  value,
  onValueChange,
  label,
  variant = 'default',
  wide = false,
  disabled = false,
  panelId,
  className,
}: SegmentedProps<T>) {
  const parts = React.useRef(new Map<T, HTMLButtonElement>());
  const tabs = variant === 'tabs';

  const choose = (next: T) => {
    if (next !== value) onValueChange(next);
    parts.current.get(next)?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const step = KEY_STEP[event.key];
    if (!tabs || step === undefined) return;
    const enabled = options.filter((option) => !disabled && option.disabled !== true);
    const index = enabled.findIndex((option) => option.value === value);
    const target = enabled[step(Math.max(index, 0), enabled.length)];
    if (target === undefined) return;
    event.preventDefault();
    choose(target.value);
  };

  return (
    <div
      role={tabs ? 'tablist' : 'group'}
      aria-label={label}
      data-slot="segmented"
      className={cn(
        'max-w-full rounded-full',
        tabs ? 'scrollbar-none flex w-fit gap-1 overflow-x-auto bg-secondary p-1' : 'inline-flex gap-0.5 bg-background p-1',
        wide && 'flex w-full',
        className,
      )}
      onKeyDown={onKeyDown}
    >
      {options.map((option) => {
        const chosen = option.value === value;
        return (
          <button
            key={option.value}
            ref={(node) => {
              if (node === null) parts.current.delete(option.value);
              else parts.current.set(option.value, node);
            }}
            type="button"
            role={tabs ? 'tab' : undefined}
            aria-selected={tabs ? chosen : undefined}
            aria-controls={tabs ? panelId?.(option.value) : undefined}
            aria-pressed={tabs ? undefined : chosen}
            tabIndex={tabs && !chosen ? -1 : undefined}
            disabled={disabled || option.disabled === true}
            className={cn(
              'inline-flex h-10 shrink-0 items-center justify-center whitespace-nowrap rounded-full px-3.5 text-sm leading-tight font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-50 md:h-8',
              tabs
                ? 'text-muted-foreground aria-selected:bg-background aria-selected:font-semibold aria-selected:text-foreground aria-selected:shadow-xs'
                : 'text-foreground aria-pressed:bg-inverse aria-pressed:text-inverse-foreground',
              wide && 'flex-1',
            )}
            onClick={() => choose(option.value)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export { Segmented };
export type { SegmentedOption, SegmentedProps };
