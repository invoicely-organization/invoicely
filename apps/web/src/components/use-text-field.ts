import { useEffect, useId, useRef, useState, type ChangeEvent, type Ref } from 'react';

/**
 * The props of a controlled field that react-hook-form's <Controller> spreads (`{...field}`), plus what FormField gives
 * its child (`id`, `aria-invalid`, `aria-describedby`).
 */
export interface ControlledFieldProps<V> {
  readonly value: V | null;
  readonly onChange: (value: V | null) => void;
  readonly onBlur?: (() => void) | undefined;
  readonly name?: string | undefined;
  readonly ref?: Ref<HTMLInputElement> | undefined;
  readonly disabled?: boolean | undefined;
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | 'true' | 'false' | undefined;
  readonly 'aria-describedby'?: string | undefined;
  readonly className?: string | undefined;
}

export type ParsedText<V> = { readonly ok: true; readonly value: V | null } | { readonly ok: false; readonly message: string };

interface Options<V> {
  readonly value: V | null;
  readonly onChange: (value: V | null) => void;
  readonly onBlur?: (() => void) | undefined;
  readonly parse: (text: string) => ParsedText<V>;
  readonly format: (value: V) => string;
  readonly describedBy?: string | undefined;
  readonly ariaInvalid?: boolean | 'true' | 'false' | undefined;
  // Told whether the text is a value or empty (true) or not a value (false), on every change: both give the form null,
  // so a form that must stop on a wrong text (INV-83 К9) learns it here.
  readonly onTextValidity?: ((valid: boolean) => void) | undefined;
}

/**
 * The text of a field and its value: the form gets a value only from a valid text, and null from an empty or wrong
 * one ("стойността не се подава"); the message of a wrong text shows under the field once the field is left. After a
 * valid text is left, the field shows the value formatted. A value set by the form (reset, default) replaces the text.
 */
export function useTextField<V>(options: Options<V>) {
  const { value, onChange, onBlur, parse, format } = options;
  const messageId = useId();
  const [text, setText] = useState(() => (value === null ? '' : format(value)));
  const [message, setMessage] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const emitted = useRef<V | null>(value);

  useEffect(() => {
    if (Object.is(value, emitted.current)) return;
    emitted.current = value;
    setText(value === null ? '' : format(value));
    setMessage(null);
  }, [value, format]);

  const emit = (next: V | null) => {
    if (Object.is(next, emitted.current)) return;
    emitted.current = next;
    onChange(next);
  };

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const next = event.target.value;
    setText(next);
    const parsed = parse(next);
    options.onTextValidity?.(parsed.ok);
    if (parsed.ok) {
      setMessage(null);
      emit(parsed.value);
    } else {
      setMessage(parsed.message);
      emit(null);
    }
  };

  const handleBlur = () => {
    setLeft(true);
    const parsed = parse(text);
    if (parsed.ok && parsed.value !== null) setText(format(parsed.value));
    onBlur?.();
  };

  // A value chosen another way (the calendar of DateInput): the text follows it.
  const setValue = (next: V) => {
    setText(format(next));
    setMessage(null);
    options.onTextValidity?.(true);
    emit(next);
  };

  const shown = left ? message : null;
  const describedBy = [options.describedBy, shown === null ? undefined : messageId].filter(Boolean).join(' ');
  const invalid = shown !== null || options.ariaInvalid === true || options.ariaInvalid === 'true';

  return {
    text,
    message: shown,
    messageId,
    setValue,
    inputProps: {
      value: text,
      onChange: handleChange,
      onBlur: handleBlur,
      'aria-invalid': invalid ? true : undefined,
      'aria-describedby': describedBy === '' ? undefined : describedBy,
    },
  };
}
