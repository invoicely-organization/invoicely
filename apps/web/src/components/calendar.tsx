import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react';
import { addDays, addMonths, dateParts, daysInMonth, toIsoDate, weekdayMondayFirst } from '../helpers/date';
import { Button } from './button';
import { dayLabel, monthTitle, WEEK } from './calendar-names';
import { t } from '../i18n/t';

export interface CalendarProps {
  /** The day the calendar opens on and focuses, "YYYY-MM-DD". */
  readonly initial: string;
  readonly selected: string | null;
  readonly onSelect: (iso: string) => void;
  /** Esc: close and give the focus back to the button that opened it. */
  readonly onClose: () => void;
}

const MOVES: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };

// The month as weeks from Monday; the days of other months are empty cells, so each day number is there once.
function weeksOf(year: number, month: number): (number | null)[][] {
  const lead = weekdayMondayFirst({ year, month, day: 1 });
  const cells: (number | null)[] = [...Array.from({ length: lead }, () => null)];
  for (let d = 1; d <= daysInMonth(year, month); d++) cells.push(d);
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (number | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

// The calendar of DateInput, on the text "YYYY-MM-DD" only (ADR-001 §6): no `Date`, so the time zone never moves a day.
// Keyboard: the arrows move by a day or a week, PageUp and PageDown by a month, Enter picks, Tab stays inside, Esc closes.
export function Calendar({ initial, selected, onSelect, onClose }: CalendarProps) {
  const [focusDay, setFocusDay] = useState(initial);
  const [moved, setMoved] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const parts = dateParts(focusDay) ?? { year: 2026, month: 1, day: 1 };
  const period = `${String(parts.year).padStart(4, '0')}-${String(parts.month).padStart(2, '0')}`;

  useEffect(() => {
    if (!moved) return;
    box.current?.querySelector<HTMLButtonElement>(`[data-day="${focusDay}"]`)?.focus();
    setMoved(false);
  }, [focusDay, moved]);

  const moveTo = (iso: string) => {
    setFocusDay(iso);
    setMoved(true);
  };

  const showMonth = (n: number) => {
    const next = dateParts(`${addMonths(period, n)}-01`);
    if (next === null) return;
    setFocusDay(toIsoDate({ ...next, day: Math.min(parts.day, daysInMonth(next.year, next.month)) }));
  };

  const onDayKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = MOVES[event.key];
    if (step !== undefined) {
      event.preventDefault();
      moveTo(addDays(focusDay, step));
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      const next = dateParts(`${addMonths(period, event.key === 'PageUp' ? -1 : 1)}-01`);
      if (next !== null) moveTo(toIsoDate({ ...next, day: Math.min(parts.day, daysInMonth(next.year, next.month)) }));
    }
  };

  // ADR-001 §16: the focus stays inside the calendar until it closes.
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'Tab' || box.current === null) return;
    const stops = Array.from(box.current.querySelectorAll<HTMLElement>('button:not([disabled])')).filter(
      (el) => el.tabIndex >= 0,
    );
    const first = stops[0];
    const last = stops[stops.length - 1];
    if (first === undefined || last === undefined) return;
    const index = stops.indexOf(document.activeElement instanceof HTMLElement ? document.activeElement : first);
    event.preventDefault();
    const next = event.shiftKey ? (index <= 0 ? last : stops[index - 1]) : index === stops.length - 1 ? first : stops[index + 1];
    next?.focus();
  };

  return (
    <div
      ref={box}
      role="dialog"
      aria-label={t('form.calendar')}
      onKeyDown={onKeyDown}
      className="absolute top-full left-0 z-50 mt-1 flex flex-col gap-2 rounded-2xl border bg-popover p-3 text-popover-foreground shadow-lg"
    >
      <div className="flex items-center justify-between gap-2">
        <Button type="button" variant="ghost" size="icon" aria-label={t('form.previousMonth')} onClick={() => showMonth(-1)}>
          <ChevronLeftIcon aria-hidden="true" />
        </Button>
        <p className="text-base font-semibold" aria-live="polite">
          {monthTitle(parts.year, parts.month)}
        </p>
        <Button type="button" variant="ghost" size="icon" aria-label={t('form.nextMonth')} onClick={() => showMonth(1)}>
          <ChevronRightIcon aria-hidden="true" />
        </Button>
      </div>
      <table className="border-collapse">
        <thead>
          <tr>
            {WEEK.map((d) => (
              <th key={d.short} scope="col" abbr={d.name} className="size-10 text-xs font-normal text-muted-foreground">
                {d.short}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {weeksOf(parts.year, parts.month).map((week, w) => (
            <tr key={`${period}-${String(w)}`}>
              {week.map((d, i) => {
                if (d === null) return <td key={`empty-${String(i)}`} />;
                const iso = toIsoDate({ year: parts.year, month: parts.month, day: d });
                const isSelected = iso === selected;
                return (
                  <td key={iso} className="p-0 text-center">
                    <Button
                      type="button"
                      variant={isSelected ? 'default' : 'ghost'}
                      size="icon"
                      data-day={iso}
                      tabIndex={iso === focusDay ? 0 : -1}
                      aria-label={dayLabel(parts.year, parts.month, d, i)}
                      aria-pressed={isSelected}
                      onKeyDown={onDayKey}
                      onFocus={() => setFocusDay(iso)}
                      onClick={() => onSelect(iso)}
                      className="font-normal tabular-nums"
                    >
                      {String(d)}
                    </Button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
