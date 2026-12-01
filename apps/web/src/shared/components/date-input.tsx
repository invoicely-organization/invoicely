import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarIcon } from 'lucide-react';
import { formatDate, parseDateInput, todaySofia } from '../date';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { cn } from '../ui/utils';
import { Calendar } from './calendar';
import { FieldMessage } from './field-message';
import { formTexts } from './texts';
import { useTextField, type ControlledFieldProps, type ParsedText } from './use-text-field';

export type DateInputProps = ControlledFieldProps<string> & {
  // Told on every change whether the text is a date or empty (true) or not a date (false); see useTextField.
  readonly onTextValidity?: ((valid: boolean) => void) | undefined;
};

const parse = (text: string): ParsedText<string> => {
  const r = parseDateInput(text);
  return r === 'invalid' ? { ok: false, message: formTexts.dateInvalid } : { ok: true, value: r };
};

// ADR-001 §6: the only field for a date. Shows "дд.мм.гггг", has a calendar and gives "2026-10-31"; it works on the
// text, never on `Date`, so the time zone of the browser cannot turn 31.10 into 30.10.
export function DateInput({ value, onChange, onBlur, onTextValidity, className, ref, ...rest }: DateInputProps) {
  const field = useTextField({
    value,
    onChange,
    onBlur,
    onTextValidity,
    parse,
    format: formatDate,
    describedBy: rest['aria-describedby'],
    ariaInvalid: rest['aria-invalid'],
  });
  const [open, setOpen] = useState(false);
  const wrapper = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => {
    setOpen(false);
    opener.current?.focus();
  }, []);

  // A click outside closes the calendar without moving the focus.
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && wrapper.current?.contains(event.target) !== true) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  return (
    <div className="flex flex-col gap-1.5">
      <div ref={wrapper} className="relative flex gap-2">
        <Input
          {...rest}
          {...field.inputProps}
          ref={ref}
          type="text"
          inputMode="numeric"
          autoComplete="off"
          placeholder={formTexts.datePlaceholder}
          className={cn('tabular-nums', className)}
        />
        <Button
          ref={opener}
          type="button"
          variant="outline"
          size="icon"
          aria-label={formTexts.openCalendar}
          aria-haspopup="dialog"
          aria-expanded={open}
          disabled={rest.disabled}
          onClick={() => setOpen((o) => !o)}
        >
          <CalendarIcon aria-hidden="true" />
        </Button>
        {open && (
          <Calendar
            initial={value ?? todaySofia()}
            selected={value}
            onSelect={(iso) => {
              field.setValue(iso);
              close();
            }}
            onClose={close}
          />
        )}
      </div>
      {field.message !== null && <FieldMessage id={field.messageId}>{field.message}</FieldMessage>}
    </div>
  );
}
