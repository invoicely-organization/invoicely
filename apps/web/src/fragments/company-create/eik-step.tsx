import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { EikLookup } from '../../services/companies';
import { lookupEik } from '../../services/generated';
import { FormField } from '../../components/form-field';
import { Button } from '../../components/button';
import { Input } from '../../components/input';
import { t } from '../../i18n/t';

const EIK_FORMAT = /^\d{9}(\d{4})?$/;

// What is wrong with the ЕИК: nothing typed ("Задължително поле") or not an ЕИК ("Невалиден ЕИК", which also stops
// "Намери", К2).
type EikError = 'required' | 'invalid';
const ERROR_TEXT: Readonly<Record<EikError, string>> = { required: t('companyCreate.required'), invalid: t('companyCreate.invalidEik') };

/** What "Намери" gave for an ЕИК with a right check digit: the VAT number and what VIES knows. */
export interface EikFound {
  readonly eik: string;
  readonly vatNumber: string | null;
  readonly vies: { readonly status: 'found'; readonly name: string | null; readonly address: string | null } | { readonly status: 'not_found' | 'unavailable' };
}

// An api that does not answer is the same for the user as a VIES that does not: the data is typed by hand (INV-82 К4).
export function foundOf(eik: string, answer: EikLookup | null): EikFound {
  return { eik, vatNumber: answer?.vatNumber ?? null, vies: answer?.vies ?? { status: 'unavailable' } };
}

interface EikStepProps {
  readonly onFound: (found: EikFound) => void;
}

// The step "ЕИК" of "Добави фирма" (INV-210 К1–К3): one field and "Намери". The api checks the ЕИК (the check digit,
// then VIES, at most 5 s) as soon as it has 9 or 13 digits, so a wrong one shows "Невалиден ЕИК" and stops "Намери"
// before it is pressed; "Намери" (or Enter) waits for that same answer and opens the step "Данни".
export function EikStep({ onFound }: EikStepProps) {
  const [eik, setEik] = useState('');
  const [error, setError] = useState<EikError | null>(null);
  const [pending, setPending] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  // One request per ЕИК; null is an api that did not answer.
  const answers = useRef(new Map<string, Promise<EikLookup | null>>());
  const current = useRef('');

  // The focus is on the only field of the step, also after "Друг ЕИК" (К4, К11).
  useEffect(() => {
    field.current?.focus();
  }, []);

  function lookup(value: string): Promise<EikLookup | null> {
    let answer = answers.current.get(value);
    if (answer === undefined) {
      answer = lookupEik(value).catch(() => null);
      answers.current.set(value, answer);
    }
    return answer;
  }

  function onChange(value: string): void {
    const v = value.trim();
    setEik(value);
    setError(null);
    current.current = v;
    if (!EIK_FORMAT.test(v)) return;
    // A late answer for an ЕИК that is no longer in the field is dropped.
    void lookup(v).then((answer) => {
      if (current.current === v && answer !== null && !answer.valid) setError('invalid');
    });
  }

  function onBlur(): void {
    const v = eik.trim();
    if (v !== '' && !EIK_FORMAT.test(v)) setError('invalid');
  }

  async function find(): Promise<void> {
    const v = eik.trim();
    if (pending) return;
    if (v === '') return setError('required');
    if (!EIK_FORMAT.test(v)) return setError('invalid');
    setPending(true);
    const answer = await lookup(v);
    setPending(false);
    if (current.current !== v) return;
    if (answer !== null && !answer.valid) return setError('invalid');
    onFound(foundOf(v, answer));
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void find();
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
      <FormField name="eik" label={t('companyCreate.eik')} hint={pending ? t('companyCreate.checking') : undefined} error={error === null ? undefined : ERROR_TEXT[error]}>
        <Input ref={field} type="text" inputMode="numeric" autoComplete="off" value={eik} onChange={(e) => onChange(e.target.value)} onBlur={onBlur} />
      </FormField>
      <Button type="submit" size="lg" disabled={error === 'invalid'} aria-busy={pending}>
        {t('companyCreate.find')}
      </Button>
    </form>
  );
}
