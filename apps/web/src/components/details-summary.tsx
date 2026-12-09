import type { ReactNode } from 'react';
import { Button } from './button';

interface DetailsSummaryProps {
  /** The name of the group for a screen reader, e.g. „Детайли“. */
  readonly label: string;
  /** What the details hold now, one part each: a text, or a <SummaryValue />. */
  readonly parts: readonly ReactNode[];
  /** The text of the link that opens the details, e.g. „Промени вид, код, мярка“. */
  readonly changeLabel: string;
  readonly onChange: () => void;
  /** One line with the link at its end and no box of its own, for a summary inside a block that is tinted already
   * („Нов контрагент“ in an invoice, INV-226). */
  readonly inline?: boolean;
}

// The dot between two parts of the line, as the sketches draw it: „вид услуга · код 3 · мярка час“.
const SEPARATOR = '·';

// The details of a form while they are collapsed (the rule "детайлите са скрити" of the flow sketches): one muted line
// in a tinted box that says what they hold now, and the link that opens them.
export function DetailsSummary({ label, parts, changeLabel, onChange, inline = false }: DetailsSummaryProps) {
  const change = (
    <Button type="button" variant="link" size="inline" onClick={onChange}>
      {changeLabel}
    </Button>
  );
  return (
    <div
      role="group"
      aria-label={label}
      className={inline ? 'flex flex-wrap items-baseline gap-x-2 gap-y-1' : 'flex flex-col items-start gap-2 rounded-xl bg-muted px-4.5 py-3.5'}
    >
      <ul className="flex flex-wrap gap-x-2 gap-y-1 text-sm text-muted-foreground">
        {parts.map((part, i) => (
          <li key={i} className="flex gap-x-2">
            {i > 0 && <span aria-hidden="true">{SEPARATOR}</span>}
            <span>{part}</span>
          </li>
        ))}
      </ul>
      {inline ? (
        <span className="flex gap-x-2 text-sm">
          <span aria-hidden="true" className="text-muted-foreground">
            {SEPARATOR}
          </span>
          {change}
        </span>
      ) : (
        change
      )}
    </div>
  );
}

/** A part of the line that names its value: the name muted, the value dark, e.g. „вид услуга“. */
export function SummaryValue({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <>
      {label} <strong className="font-semibold text-foreground">{value}</strong>
    </>
  );
}
