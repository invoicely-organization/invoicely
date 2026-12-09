import { useState, type KeyboardEvent } from 'react';
import { COUNTERPARTY_MESSAGES, ibanInputSchema } from '@invoicely/shared';
import { Button } from '../../components/button';
import { FormField } from '../../components/form-field';
import { Input } from '../../components/input';
import { SectionLabel } from '../../components/section-label';
import { groupedIban } from '../../helpers/iban';
import { t } from '../../i18n/t';
import type { CounterpartyForm } from './use-counterparty-form';

// „Банкови сметки“ of a counterparty (INV-223 К10): the accounts added so far, each with „Махни“, and one field with
// „Добави IBAN“. The IBAN is checked by the rule of the contract (`ibanInputSchema`: without spaces, in capitals, ISO
// 13616) when it is added; the accounts go to the server with „Запиши“ of the form.
export function CounterpartyIbans({ form }: { readonly form: CounterpartyForm }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const { ibans } = form.values;

  function add(): void {
    const parsed = ibanInputSchema.safeParse(text);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? COUNTERPARTY_MESSAGES.invalidIban);
    if (ibans.includes(parsed.data)) return setError(COUNTERPARTY_MESSAGES.ibanTwice);
    form.setIbans([...ibans, parsed.data]);
    setText('');
    setError(undefined);
  }

  // Enter in the field adds the account; it does not save the form.
  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    add();
  }

  return (
    <div className="flex flex-col gap-3">
      <SectionLabel asChild>
        <h2>{t('counterparties.ibans')}</h2>
      </SectionLabel>
      {ibans.length > 0 && (
        <ul className="flex flex-col gap-1">
          {ibans.map((iban) => (
            <li key={iban} className="flex flex-wrap items-center gap-3">
              <span className="font-mono tabular-nums">{groupedIban(iban)}</span>
              <Button
                type="button"
                variant="link"
                size="sm"
                className="px-0"
                aria-label={t('counterparties.removeIban', { iban: groupedIban(iban) })}
                onClick={() => form.setIbans(ibans.filter((other) => other !== iban))}
              >
                {t('counterparties.remove')}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1 md:max-w-sm">
          <FormField name="iban" label={t('counterparties.iban')} error={error}>
            <Input
              type="text"
              autoComplete="off"
              className="font-mono tabular-nums"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setError(undefined);
              }}
              onKeyDown={onKeyDown}
            />
          </FormField>
        </div>
        <Button type="button" variant="outline" className="mt-6" onClick={add}>
          {t('counterparties.addIban')}
        </Button>
      </div>
    </div>
  );
}
