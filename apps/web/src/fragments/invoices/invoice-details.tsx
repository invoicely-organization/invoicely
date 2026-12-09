import { INVOICE_CURRENCY, INVOICE_NOTE_MAX_LENGTH } from '@invoicely/shared';
import { Button } from '../../components/button';
import { CurrencySelect } from '../../components/currency-select';
import { DateInput } from '../../components/date-input';
import { DetailsSummary, SummaryValue } from '../../components/details-summary';
import { FormField } from '../../components/form-field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../components/select';
import { Textarea } from '../../components/textarea';
import { formatDate } from '../../helpers/date';
import { groupedIban } from '../../helpers/iban';
import { t } from '../../i18n/t';
import type { BankAccount } from '../../services/bank-accounts';
import { headPath, type InvoiceForm } from './use-invoice-form';

// The value of „без сметка“ of the select of a bank account, because a list of Radix has no empty value.
const NO_ACCOUNT = 'none';

interface InvoiceDetailsProps {
  readonly form: InvoiceForm;
  /** The bank accounts of the company in the currency of the invoice. */
  readonly bankAccounts: readonly BankAccount[];
}

function accountText(account: BankAccount): string {
  return t('invoices.accountLine', { iban: groupedIban(account.iban), bank: account.bankName });
}

// „Дати, валута, сметка“ of „Нова фактура“ (the approved sketches): collapsed, one line says what the invoice will
// carry (the rule "детайлите са скрити"); open, the bank account, the three dates, the currency (the euro, ADR-003 §1)
// and the note.
export function InvoiceDetails({ form, bankAccounts }: InvoiceDetailsProps) {
  const { values, errors } = form;
  const account = bankAccounts.find((a) => a.id === values.bankAccountId);

  if (!form.detailsOpen) {
    const hasNote = values.note.trim() !== '';
    return (
      <DetailsSummary
        label={t('invoices.details.label')}
        changeLabel={t('invoices.details.change')}
        onChange={() => form.setDetailsOpen(true)}
        parts={[
          <SummaryValue key="issue" label={t('invoices.details.issuedOn')} value={values.issueDate === null ? t('invoices.details.noDate') : formatDate(values.issueDate)} />,
          <SummaryValue
            key="event"
            label={t('invoices.details.taxEvent')}
            value={values.taxEventDate === null ? t('invoices.details.noDate') : formatDate(values.taxEventDate)}
          />,
          <SummaryValue key="currency" label={t('invoices.details.currency')} value={INVOICE_CURRENCY} />,
          account === undefined ? t('invoices.details.noAccount') : <SummaryValue key="account" label={t('invoices.details.account')} value={accountText(account)} />,
          ...(values.dueDate === null && !hasNote
            ? [t('invoices.details.noDueNoNote')]
            : [
                values.dueDate === null ? (
                  t('invoices.details.noDue')
                ) : (
                  <SummaryValue key="due" label={t('invoices.details.due')} value={formatDate(values.dueDate)} />
                ),
                hasNote ? t('invoices.details.withNote') : t('invoices.details.noNote'),
              ]),
        ]}
      />
    );
  }

  return (
    <div role="group" aria-label={t('invoices.details.label')} className="flex flex-col gap-5 rounded-xl bg-muted px-4.5 py-3.5">
      <div className="grid gap-5 md:grid-cols-2">
        <FormField name={headPath('bankAccountId')} label={t('invoices.field.bankAccount')} error={errors[headPath('bankAccountId')]}>
          <BankAccountSelect bankAccounts={bankAccounts} value={values.bankAccountId} onChange={(id) => form.set('bankAccountId', id)} />
        </FormField>
        <FormField name={headPath('issueDate')} label={t('invoices.field.issueDate')} error={errors[headPath('issueDate')]}>
          <DateInput value={values.issueDate} onChange={(date) => form.set('issueDate', date)} />
        </FormField>
        <FormField name={headPath('taxEventDate')} label={t('invoices.field.taxEventDate')} error={errors[headPath('taxEventDate')]}>
          <DateInput value={values.taxEventDate} onChange={(date) => form.set('taxEventDate', date)} />
        </FormField>
        <FormField name={headPath('dueDate')} label={t('invoices.field.dueDate')} error={errors[headPath('dueDate')]}>
          <DateInput value={values.dueDate} onChange={(date) => form.set('dueDate', date)} />
        </FormField>
        <FormField name="currency" label={t('invoices.field.currency')}>
          <CurrencySelect value={INVOICE_CURRENCY} onChange={() => undefined} disabled />
        </FormField>
      </div>
      <FormField
        name={headPath('note')}
        label={t('invoices.field.note')}
        hint={t('invoices.field.noteHint', { max: INVOICE_NOTE_MAX_LENGTH })}
        error={errors[headPath('note')]}
      >
        <Textarea value={values.note} placeholder={t('invoices.field.notePlaceholder')} onChange={(event) => form.set('note', event.target.value)} />
      </FormField>
      <Button type="button" variant="link" size="inline" className="self-start" onClick={() => form.setDetailsOpen(false)}>
        {t('invoices.details.hide')}
      </Button>
    </div>
  );
}

interface BankAccountSelectProps {
  readonly bankAccounts: readonly BankAccount[];
  readonly value: string | null;
  readonly onChange: (id: string | null) => void;
  /** Given by FormField: the label points to the trigger, the error is tied to it (ADR-001 §16). */
  readonly id?: string | undefined;
  readonly 'aria-invalid'?: boolean | undefined;
  readonly 'aria-describedby'?: string | undefined;
}

function BankAccountSelect({ bankAccounts, value, onChange, ...field }: BankAccountSelectProps) {
  return (
    <Select value={value ?? NO_ACCOUNT} onValueChange={(next) => onChange(next === NO_ACCOUNT ? null : next)}>
      <SelectTrigger {...field}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_ACCOUNT}>{t('invoices.details.noAccount')}</SelectItem>
        {bankAccounts.map((account) => (
          <SelectItem key={account.id} value={account.id}>
            {accountText(account)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
