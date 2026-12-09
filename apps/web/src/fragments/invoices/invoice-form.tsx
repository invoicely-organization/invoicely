import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CircleAlertIcon, TriangleAlertIcon } from 'lucide-react';
import { INVOICE_CURRENCY } from '@invoicely/shared';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { toast } from '../../components/toast';
import { UnsavedChangesGuard } from '../../components/unsaved-changes-guard';
import { ApiError } from '../../helpers/api-error';
import { todaySofia } from '../../helpers/date';
import { formatMoney } from '../../helpers/money';
import { useDebounced } from '../../helpers/use-debounced';
import { t } from '../../i18n/t';
import type { BankAccount } from '../../services/bank-accounts';
import { createIssuedInvoice, issueInvoice, updateIssuedInvoice } from '../../services/generated';
import { keepIssuedInvoice, readInvoiceSums, useInvoiceSums, type InvoiceDraft, type IssuedInvoice } from '../../services/issued-invoices';
import { useIntent } from '../../services/use-intent';
import { useVatTreatments, type VatTreatment } from '../../services/vat-treatments';
import { CounterpartyPicker } from '../counterparties/counterparty-picker';
import { InvoiceCounterpartyBox } from './invoice-counterparty-box';
import { InvoiceDetails } from './invoice-details';
import { InvoiceLines } from './invoice-lines';
import { InvoiceTotals } from './invoice-totals';
import { draftErrors, draftOf, issueErrors, previewDraftOf, type InvoiceValues } from './invoice-values';
import { headPath, useInvoiceForm } from './use-invoice-form';

// The sums follow the typing after this pause.
const SUMS_DELAY_MS = 300;

/** The draft on the server this form is of: its id, its version and what was saved. */
interface SavedDraft {
  readonly id: string;
  readonly version: number;
  readonly text: string;
}

/** What stopped „Издай“ or a save and belongs to no field: the text and, when there is where to fix it, the link. */
interface Notice {
  readonly message: string;
  readonly link?: ReactNode;
}

/** The question of „Издай“: the number, the counterparty and the sum it names. */
interface Question {
  readonly number: string;
  readonly name: string;
  readonly grossCents: number;
}

interface InvoiceFormProps {
  readonly companyId: string;
  readonly initial: InvoiceValues;
  /** The draft the form opens; undefined for „Нова фактура“. */
  readonly invoice?: IssuedInvoice;
  /** The bank accounts of the company in the currency of the invoice. */
  readonly bankAccounts: readonly BankAccount[];
  /** What an invoice may carry on the date the form opens with. */
  readonly treatments: readonly VatTreatment[];
  /** The number the invoice will take; null while the sequence has no start number. */
  readonly nextNumber: string | null;
}

const textOf = (draft: InvoiceDraft): string => JSON.stringify(draft);

// „Нова фактура“ and a draft (INV-219 К2–К5, К8–К13; the approved sketches): one question, „на кого и какво“: the
// counterparty and the lines, with the dates, the account and the note collapsed in one line. The sums are the
// server's. „Запази чернова“ saves the form as it is; „Издай“, the one main action, checks it, asks with the number and
// the sum, saves and issues with one Idempotency-Key per intent, then shows the issued invoice.
export function InvoiceForm({ companyId, initial, invoice, bankAccounts, treatments: initialTreatments, nextNumber }: InvoiceFormProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const form = useInvoiceForm(initial);
  const { values, errors } = form;
  const draft = useMemo(() => draftOf(values), [values]);
  const text = textOf(draft);
  const [saved, setSaved] = useState<SavedDraft | null>(invoice === undefined ? null : { id: invoice.id, version: invoice.version, text: textOf(draftOf(initial)) });
  // The form as it was opened: a new one left without a change asks nothing.
  const [clean, setClean] = useState(text);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);
  const inFlight = useRef(false);
  const noticeBox = useRef<HTMLDivElement>(null);
  const saveIntent = useIntent(draft);
  const issueIntent = useIntent({ id: saved?.id, draft });

  // The treatments follow the date of issue (a reference list with dates, ADR-006); while they load, the last ones stay.
  const treatments = useVatTreatments(companyId, 'invoice', values.issueDate ?? todaySofia()).data?.items ?? initialTreatments;

  const previewDraft = useMemo(() => {
    const asked = previewDraftOf(draft);
    return draftErrors(asked).length === 0 ? asked : null;
  }, [draft]);
  const sums = useInvoiceSums(companyId, useDebounced(previewDraft, SUMS_DELAY_MS));

  // What stopped the action is said at the end of the form and takes the focus.
  useEffect(() => {
    if (notice !== null) noticeBox.current?.focus();
  }, [notice]);

  // The draft on the server is this form: a new one is created (one key per intent), a changed one saved again.
  async function persist(): Promise<SavedDraft> {
    if (saved !== null && saved.text === text) return saved;
    const answer =
      saved === null
        ? await createIssuedInvoice(companyId, draft, { 'Idempotency-Key': saveIntent.key })
        : await updateIssuedInvoice(companyId, saved.id, { ...draft, version: saved.version });
    saveIntent.complete();
    keepIssuedInvoice(queryClient, companyId, answer);
    const next = { id: answer.id, version: answer.version, text };
    flushSync(() => {
      setSaved(next);
      setClean(text);
    });
    return next;
  }

  function showFailure(error: unknown): void {
    if (!(error instanceof ApiError)) return setNotice({ message: t('form.actionFailed') });
    if (error.fields.length > 0) return form.showErrors(error.fields);
    setNotice({ message: error.message, link: linkOf(error.code) });
  }

  // Where what stopped „Издай“ is fixed: the counterparty, the company, the numbering, or the invoice already issued.
  function linkOf(code: string): ReactNode {
    const className = 'font-medium underline underline-offset-4';
    if (code === 'COUNTERPARTY_DATA_MISSING' && values.counterparty !== null) {
      return (
        <Link to="/c/$companyId/counterparties/$counterpartyId" params={{ companyId, counterpartyId: values.counterparty.id }} className={className}>
          {t('invoices.openCounterparty', { name: values.counterparty.name })}
        </Link>
      );
    }
    if (code === 'ISSUER_DATA_MISSING') {
      return (
        <Link to="/c/$companyId" params={{ companyId }} className={className}>
          {t('invoices.openCompany')}
        </Link>
      );
    }
    if (code === 'START_NUMBER_REQUIRED') {
      return (
        <Link to="/c/$companyId/numbering" params={{ companyId }} className={className}>
          {t('invoices.numbering')}
        </Link>
      );
    }
    if (code === 'ALREADY_ISSUED' && saved !== null) {
      return (
        <Link to="/c/$companyId/sales/invoices/$invoiceId" params={{ companyId, invoiceId: saved.id }} className={className}>
          {t('invoices.openIssued')}
        </Link>
      );
    }
    return undefined;
  }

  async function run(work: () => Promise<void>): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setNotice(null);
    form.clearErrors();
    try {
      await work();
    } catch (error) {
      showFailure(error);
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  // „Запази чернова“ (К4): the form as it is; a new draft gets its own address, so a reload opens it again.
  function saveDraft(): Promise<void> {
    const wrong = draftErrors(draft);
    if (wrong.length > 0) return Promise.resolve(form.showErrors(wrong));
    return run(async () => {
      const isNew = saved === null;
      const next = await persist();
      toast(t('invoices.draftSaved'));
      if (isNew) await navigate({ to: '/c/$companyId/sales/invoices/$invoiceId/edit', params: { companyId, invoiceId: next.id }, replace: true });
    });
  }

  // „Издай“ (К5, К8): the form is checked first, by the rules of the contract for an invoice that can be issued (they
  // hold those of a draft); then the question names the number and the sum.
  function askIssue(): Promise<void> {
    const wrong = issueErrors(draft);
    if (wrong.length > 0) return Promise.resolve(form.showErrors(wrong));
    const { counterparty } = values;
    if (counterparty === null) return Promise.resolve();
    if (nextNumber === null) {
      setNotice({ message: t('invoices.startNumberMissing'), link: linkOf('START_NUMBER_REQUIRED') });
      return Promise.resolve();
    }
    return run(async () => {
      const { grossCents } = await readInvoiceSums(companyId, draft);
      setQuestion({ number: nextNumber, name: counterparty.name, grossCents });
    });
  }

  // The answer „Издай“ of the question (К5, К12): the draft is saved, then issued. A second click while it works does
  // nothing; what the server refuses is shown in the form, with the question closed.
  function issue(): Promise<void> {
    return run(async () => {
      const { id, version } = await persist();
      const issued = await issueInvoice(companyId, id, { version }, { 'Idempotency-Key': issueIntent.key });
      issueIntent.complete();
      keepIssuedInvoice(queryClient, companyId, issued);
      toast.success(t('invoices.issuedToast', { number: issued.number ?? '' }));
      await navigate({ to: '/c/$companyId/sales/invoices/$invoiceId', params: { companyId, invoiceId: issued.id } });
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void askIssue();
  }

  return (
    <form className="flex flex-col gap-6" noValidate onSubmit={onSubmit}>
      <UnsavedChangesGuard dirty={text !== clean} />
      <div className="grid gap-5 md:grid-cols-2 md:items-start">
        <div className="flex flex-col gap-3">
          <CounterpartyPicker
            companyId={companyId}
            label={t('invoices.field.counterparty')}
            name={headPath('counterparty')}
            value={values.counterparty}
            error={errors[headPath('counterparty')]}
            onChange={(counterparty) => form.set('counterparty', counterparty)}
          />
          {values.counterparty !== null && <InvoiceCounterpartyBox companyId={companyId} counterpartyId={values.counterparty.id} />}
        </div>
        <InvoiceDetails form={form} bankAccounts={bankAccounts} />
      </div>
      <InvoiceLines companyId={companyId} form={form} treatments={treatments} sums={sums.data} />
      {sums.data?.warnings.map((warning) => (
        <Alert key={warning.code} variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>{warning.message}</p>
          </AlertDescription>
        </Alert>
      ))}
      <InvoiceTotals companyId={companyId} sums={sums.data} nextNumber={nextNumber} />
      {notice !== null && (
        <Alert ref={noticeBox} tabIndex={-1} variant="destructive" className="outline-none">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p>{notice.message}</p>
            {notice.link}
          </AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap justify-end gap-3 border-t pt-5">
        <Button type="button" variant="outline" disabled={pending} onClick={() => void saveDraft()}>
          {t('invoices.saveDraft')}
        </Button>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {t('invoices.issue')}
        </Button>
      </div>
      <ConfirmDialog
        open={question !== null}
        onOpenChange={(open) => {
          if (!open) setQuestion(null);
        }}
        title={
          question === null
            ? ''
            : t('invoices.question', { number: question.number, name: question.name, sum: formatMoney(question.grossCents, INVOICE_CURRENCY) })
        }
        description={t('invoices.questionNote')}
        actionLabel={t('invoices.issue')}
        onConfirm={issue}
      />
    </form>
  );
}
