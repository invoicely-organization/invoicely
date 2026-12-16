import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQueryClient } from '@tanstack/react-query';
import { CircleAlertIcon, TriangleAlertIcon } from 'lucide-react';
import type { FieldError } from '@invoicely/shared';
import { Alert, AlertDescription } from '../../components/alert';
import { Button } from '../../components/button';
import { fieldId } from '../../components/form-field';
import { toast } from '../../components/toast';
import { UnsavedChangesGuard } from '../../components/unsaved-changes-guard';
import { ApiError } from '../../helpers/api-error';
import { todaySofia } from '../../helpers/date';
import { useDebounced } from '../../helpers/use-debounced';
import { t } from '../../i18n/t';
import type { BankAccount } from '../../services/bank-accounts';
import type { EikFound } from '../../services/companies';
import { useCounterparty, type CounterpartyType } from '../../services/counterparties';
import { createIssuedInvoice, issueInvoice, updateIssuedInvoice } from '../../services/generated';
import { keepIssuedInvoice, readInvoiceSums, useInvoiceSums, type InvoiceDraft, type IssuedInvoice } from '../../services/issued-invoices';
import { refreshProducts } from '../../services/products';
import { sequenceKeys } from '../../services/sequences';
import { useIntent } from '../../services/use-intent';
import { useVatTreatments, type VatTreatment } from '../../services/vat-treatments';
import { CounterpartyInvoiceBlock } from '../counterparties/counterparty-form';
import { CounterpartyPicker, pickedOf, type PickedCounterparty } from '../counterparties/counterparty-picker';
import { useCounterpartyForm } from '../counterparties/use-counterparty-form';
import { InvoiceCounterpartyBox, InvoiceDetails, InvoiceLines, InvoiceNumberField, InvoiceQuestion, InvoiceTotals, type IssueQuestion } from './invoice-fields';
import {
  draftErrors,
  draftOf,
  EXPORT_GOODS_TREATMENT,
  issueCheckOf,
  issueErrors,
  lineTreatmentOf,
  linesForCounterparty,
  numberStateOf,
  numberToIssue,
  treatmentsFor,
  previewDraftOf,
  withoutUntouched,
  type InvoiceLineValues,
  type InvoiceNumbering,
  type InvoiceValues,
} from './invoice-values';
import { headPath, linesWithProducts, useInvoiceForm } from './use-invoice-form';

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

interface InvoiceFormProps {
  readonly companyId: string;
  readonly initial: InvoiceValues;
  /** The draft the form opens; undefined for „Нова фактура“. */
  readonly invoice?: IssuedInvoice;
  /** The bank accounts of the company in the currency of the invoice. */
  readonly bankAccounts: readonly BankAccount[];
  /** What an invoice may carry on the date the form opens with. */
  readonly treatments: readonly VatTreatment[];
  /** The sequence of the invoices: „Фактура №“ is written against it. */
  readonly numbering: InvoiceNumbering;
}

const textOf = (draft: InvoiceDraft): string => JSON.stringify(draft);

// „Нова фактура“ and a draft (the approved sketches): one question, „на кого и какво“.
// The counterparty is chosen, or added in a block of the form itself; the number is written in „Фактура №“; the lines
// are typed, with the unit on the row. The dates, the account and the note are collapsed in one line; the sums are
// the server's. „Запази чернова“ saves the form as it is; „Издай“, the one main action, checks it and asks in place of
// the buttons, then writes the new counterparty and products, saves and issues with one Idempotency-Key per intent.
// No window opens on the way.
export function InvoiceForm({ companyId, initial, invoice, bankAccounts, treatments: initialTreatments, numbering }: InvoiceFormProps) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const form = useInvoiceForm(initial);
  // The block „Нов контрагент“ in place of „Контрагент“, with the one form of a counterparty.
  const newCounterparty = useCounterpartyForm(companyId, { forInvoice: true });
  const [addingCounterparty, setAddingCounterparty] = useState(false);
  const { values, errors } = form;
  const draft = useMemo(() => draftOf(values), [values]);
  const text = textOf(draft);
  const [saved, setSaved] = useState<SavedDraft | null>(invoice === undefined ? null : { id: invoice.id, version: invoice.version, text: textOf(draftOf(initial)) });
  // The form as it was opened: a new one left without a change asks nothing.
  const [clean, setClean] = useState(text);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  // The question stands for the form as it was asked about; a change takes it away.
  const asked = `${text}|${addingCounterparty ? JSON.stringify(newCounterparty.values) : ''}`;
  const [question, setQuestion] = useState<(IssueQuestion & { readonly asked: string }) | null>(null);
  const inFlight = useRef(false);
  const noticeBox = useRef<HTMLDivElement>(null);
  const saveIntent = useIntent(draft);
  const issueIntent = useIntent({ id: saved?.id, draft });

  // The treatments follow the date of issue (a reference list with dates); while they load, the last ones stay.
  const treatments = useVatTreatments(companyId, 'invoice', values.issueDate ?? todaySofia()).data?.items ?? initialTreatments;

  // The VAT of the lines follows the client: the block while it is open, else the chosen counterparty once read.
  const chosen = useCounterparty(companyId, values.counterparty?.id ?? null);
  const blockValues = newCounterparty.values;
  // The kind of the client: null before one is chosen, undefined while the chosen one is read.
  let clientType: CounterpartyType | null | undefined = null;
  if (addingCounterparty) clientType = blockValues.type;
  else if (values.counterparty !== null) clientType = chosen.data?.type;
  // While the chosen client is read the lines stay those of the last one known.
  const knownType = useRef<CounterpartyType | null>(null);
  if (clientType !== undefined) knownType.current = clientType;
  const lineType = clientType === undefined ? knownType.current : clientType;
  const offered = useMemo(() => treatmentsFor(treatments, lineType), [treatments, lineType]);
  const lineTreatment = lineTreatmentOf(treatments, lineType)?.id ?? '';
  const followed = useRef<string | null>(null);

  useEffect(() => {
    // An untouched line takes the treatment of the client from the first time it is known. A client of another kind
    // chosen after that also moves every line whose treatment is not for it; the client a draft opens with moves none.
    if (clientType === undefined) return;
    const key = `${clientType ?? ''}|${lineTreatment}`;
    if (followed.current === key) return;
    const changed = followed.current !== null;
    form.changeLines((lines) => linesForCounterparty(lines, treatments, clientType, changed));
    followed.current = key;
  }, [form, clientType, lineTreatment, treatments]);

  const previewDraft = useMemo(() => {
    const preview = previewDraftOf(draft);
    return draftErrors(preview).length === 0 ? preview : null;
  }, [draft]);
  const sums = useInvoiceSums(companyId, useDebounced(previewDraft, SUMS_DELAY_MS));

  // What stopped the action is said at the end of the form and takes the focus.
  useEffect(() => {
    if (notice !== null) noticeBox.current?.focus();
  }, [notice]);

  function nonEuNote(): string | undefined {
    if (lineType !== 'non_eu_company') return undefined;
    const services = treatments.find((treatment) => treatment.id === lineTreatment);
    const goods = treatments.find((treatment) => treatment.code === EXPORT_GOODS_TREATMENT);
    return services === undefined || goods === undefined ? undefined : t('invoices.nonEuNote', { services: services.title, goods: goods.title });
  }

  // The draft on the server is this form: a new one is created (one key per intent), a changed one saved again.
  async function persist(body: InvoiceDraft): Promise<SavedDraft> {
    const bodyText = textOf(body);
    if (saved !== null && saved.text === bodyText) return saved;
    const answer =
      saved === null
        ? await createIssuedInvoice(companyId, body, { 'Idempotency-Key': saveIntent.key })
        : await updateIssuedInvoice(companyId, saved.id, { ...body, version: saved.version });
    saveIntent.complete();
    keepIssuedInvoice(queryClient, companyId, answer);
    const next = { id: answer.id, version: answer.version, text: bodyText };
    flushSync(() => {
      setSaved(next);
      setClean(bodyText);
    });
    return next;
  }

  function showFailure(error: unknown): void {
    setQuestion(null);
    if (!(error instanceof ApiError)) return setNotice({ message: t('form.actionFailed') });
    if (error.fields.length > 0) return form.showErrors(error.fields);
    if (error.code === 'NUMBER_NOT_AFTER_LAST') {
      // Another invoice took the number meanwhile: it is said under „Фактура №“, and the sequence is read again.
      void queryClient.invalidateQueries({ queryKey: sequenceKeys.list(companyId) });
      return form.showErrors([{ path: headPath('requestedNumber'), code: error.code, message: error.message }]);
    }
    setNotice({ message: error.message, link: linkOf(error.code) });
  }

  // Where what stopped „Издай“ is fixed: the counterparty, the company, or the invoice already issued.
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

  function chooseCounterparty(counterparty: PickedCounterparty | null): void {
    form.set('counterparty', counterparty);
    if (counterparty !== null && addingCounterparty) closeCounterparty();
  }

  // „+ Добави нов контрагент“: the block opens in place of the field with what was typed; the rest of the
  // form stays.
  function addCounterparty(typed: string): void {
    form.set('counterparty', null);
    newCounterparty.start(typed);
    setAddingCounterparty(true);
  }

  // The row „от VIES“ of „Контрагент“: the block opens filled with the company VIES gave, VIES is not asked
  // again; it is written into „Контрагенти“ at „Издай“ or „Запази чернова“, as one typed by hand.
  function addFromVies(found: EikFound): void {
    form.set('counterparty', null);
    newCounterparty.startFromVies(found);
    setAddingCounterparty(true);
  }

  // „Откажи“ of the block: nothing is kept, „Контрагент“ is back, empty, and has the focus again.
  function closeCounterparty(): void {
    newCounterparty.clear();
    setAddingCounterparty(false);
  }

  function cancelCounterparty(): void {
    closeCounterparty();
    requestAnimationFrame(() => document.getElementById(fieldId(headPath('counterparty')))?.focus());
  }

  // The counterparty of the block is written into „Контрагенти“ and becomes the one of the invoice; null when the
  // api refused it (said in the block).
  async function counterpartyToSave(): Promise<{ readonly counterparty: PickedCounterparty | null } | null> {
    if (!addingCounterparty) return { counterparty: values.counterparty };
    const written = await newCounterparty.save();
    if (written === null) return null;
    const created = pickedOf(written);
    chooseCounterparty(created);
    return { counterparty: created };
  }

  // A line not touched since it was added is left out beside the lines with something in them, from the
  // form too, so the errors of the check and of the server stand under the lines they name.
  function keptLines(): readonly InvoiceLineValues[] {
    const kept = withoutUntouched(values.lines);
    if (kept.length !== values.lines.length) form.setLines(kept);
    return kept;
  }

  // What stops the form, by the rules of the contract (`errorsOf` of `checked`), and the block of a new counterparty:
  // each under its field. The block stands for the counterparty while it is open.
  function stopped(errorsOf: (draft: InvoiceDraft) => readonly FieldError[], checked: InvoiceDraft, extra: readonly FieldError[] = []): boolean {
    const wrong = [...errorsOf(checked).filter((error) => !(addingCounterparty && error.path === headPath('counterparty'))), ...extra];
    if (wrong.length > 0) form.showErrors(wrong);
    else form.clearErrors();
    const blockReady = !addingCounterparty || newCounterparty.check();
    return wrong.length > 0 || !blockReady;
  }

  // „Запази чернова“: the form as it is; a new draft gets its own address, so a reload opens it again.
  function saveDraft(): Promise<void> {
    keptLines();
    if (stopped(draftErrors, draft)) return Promise.resolve();
    setQuestion(null);
    return run(async () => {
      const party = await counterpartyToSave();
      if (party === null) return;
      const isNew = saved === null;
      const next = await persist(draftOf({ ...values, counterparty: party.counterparty }));
      toast(t('invoices.draftSaved'));
      if (isNew) await navigate({ to: '/c/$companyId/sales/invoices/$invoiceId/edit', params: { companyId, invoiceId: next.id }, replace: true });
    });
  }

  // „Издай“: the form is checked first, by the rules of the contract for an invoice that can be
  // issued and against the last number; then the question in place of the buttons names the number and the sum.
  function askIssue(): Promise<void> {
    const number = numberStateOf(numbering, values.requestedNumber);
    const refused: FieldError[] =
      number.kind === 'refused' ? [{ path: headPath('requestedNumber'), code: 'NUMBER_NOT_AFTER_LAST', message: number.message }] : [];
    if (stopped(issueErrors, issueCheckOf({ ...values, lines: keptLines() }), refused)) return Promise.resolve();
    const name = addingCounterparty ? blockValues.name.trim() : values.counterparty?.name;
    if (name === undefined) return Promise.resolve();
    setQuestion(null);
    return run(async () => {
      const { grossCents } = await readInvoiceSums(companyId, draft);
      const skipped = number.kind === 'skip' ? { from: number.from, to: number.to } : null;
      setQuestion({ number: numberToIssue(numbering, values.requestedNumber), name, grossCents, skipped, asked });
    });
  }

  // The answer „Издай“ of the question: the new counterparty and the new products are
  // written, the draft is saved, then issued. A second click while it works does nothing; what the server refuses is
  // shown in the form, with the question gone.
  function issue(): Promise<void> {
    return run(async () => {
      const party = await counterpartyToSave();
      if (party === null) return setQuestion(null);
      const kept = keptLines();
      const lines = await linesWithProducts(companyId, kept, treatments);
      lines.forEach((line, index) => {
        if (line.product !== kept[index]?.product) form.setLine(index, { product: line.product });
      });
      if (lines.some((line, index) => line.product !== kept[index]?.product)) void refreshProducts(queryClient, companyId);
      const { id, version } = await persist(draftOf({ ...values, counterparty: party.counterparty, lines }));
      const issued = await issueInvoice(companyId, id, { version }, { 'Idempotency-Key': issueIntent.key });
      issueIntent.complete();
      keepIssuedInvoice(queryClient, companyId, issued);
      toast.success(t('invoices.issuedToast', { number: issued.number ?? '' }));
      await navigate({ to: '/c/$companyId/sales/invoices/$invoiceId', params: { companyId, invoiceId: issued.id } });
    });
  }

  function cancelIssue(): void {
    setQuestion(null);
    requestAnimationFrame(() => document.getElementById(ISSUE_BUTTON_ID)?.focus());
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (question === null || question.asked !== asked) void askIssue();
  }

  // While „Издай“ works, the new counterparty and products it writes change the form: the question stays till the end.
  const asking = question !== null && (question.asked === asked || pending) ? question : null;

  return (
    <form className="flex flex-col gap-6" noValidate onSubmit={onSubmit}>
      <UnsavedChangesGuard dirty={text !== clean || addingCounterparty} />
      <div className="grid gap-5 wide:grid-cols-2 wide:items-start">
        {addingCounterparty ? (
          // The block stands in place of the field, under its label.
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-semibold leading-none text-muted-foreground">{t('invoices.field.counterparty')}</p>
            <CounterpartyInvoiceBlock form={newCounterparty} onCancel={cancelCounterparty} onChooseExisting={(c) => chooseCounterparty(pickedOf(c))} />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <CounterpartyPicker
              companyId={companyId}
              label={t('invoices.field.counterparty')}
              name={headPath('counterparty')}
              value={values.counterparty}
              error={errors[headPath('counterparty')]}
              onChange={chooseCounterparty}
              onAddNew={addCounterparty}
              onFromVies={addFromVies}
            />
            {values.counterparty !== null && <InvoiceCounterpartyBox companyId={companyId} counterpartyId={values.counterparty.id} />}
          </div>
        )}
        <div className="flex flex-col gap-5">
          <InvoiceNumberField form={form} numbering={numbering} />
          <InvoiceDetails form={form} bankAccounts={bankAccounts} />
        </div>
      </div>
      <InvoiceLines companyId={companyId} form={form} treatments={offered} allTreatments={treatments} lineTreatment={lineTreatment} note={nonEuNote()} sums={sums.data} />
      {sums.data?.warnings.map((warning) => (
        <Alert key={warning.code} variant="warning">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertDescription>
            <p>{warning.message}</p>
          </AlertDescription>
        </Alert>
      ))}
      <InvoiceTotals sums={sums.data} />
      {notice !== null && (
        <Alert ref={noticeBox} tabIndex={-1} variant="destructive" className="outline-none">
          <CircleAlertIcon aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p>{notice.message}</p>
            {notice.link}
          </AlertDescription>
        </Alert>
      )}
      <div className="border-t pt-5">
        {asking === null ? (
          <div className="flex flex-wrap justify-end gap-3">
            <Button type="button" variant="outline" disabled={pending} onClick={() => void saveDraft()}>
              {t('invoices.saveDraft')}
            </Button>
            <Button id={ISSUE_BUTTON_ID} type="submit" disabled={pending} aria-busy={pending}>
              {t('invoices.issue')}
            </Button>
          </div>
        ) : (
          <InvoiceQuestion question={asking} pending={pending} onCancel={cancelIssue} onIssue={() => void issue()} />
        )}
      </div>
    </form>
  );
}

// „Издай“ of the form: the focus comes back to it when the question is answered with „Откажи“.
const ISSUE_BUTTON_ID = 'invoice-issue';
