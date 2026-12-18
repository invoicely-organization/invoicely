import { useEffect, useState } from 'react';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import { queryClient } from '../../services/query-client';
import { changeSalesDocument, salesDocumentKeys, type SalesDocument } from '../../services/sales-documents';
import { toast } from '../../components/toast';
import { changeOf, emptyLine, valuesOf, vatNoticesAfter, vatNoticesShown, type DraftLineValues, type DraftValues, type ShownVatNotice, type VatNotice } from './invoice-values';

// A draft in its form keeps itself: there is no „Запази“. What is typed is held here and sent to the api a moment
// after the last key (one request at a time, each with the version of the answer before it); a new counterparty and a
// new number are sent at once; a number that fills a gap of the sequence is taken only after the person sees the
// warning of the api and confirms (`gap`). The answer is the draft as the api keeps it, with its sums, the VAT of its lines and
// what remains before „Издай“: the form shows those, nothing of them is worked out here. When the api moves the VAT of
// a written line after a new counterparty, its answer says so and the form keeps that (`vatNotices`) until the person
// has seen it: the sums changed with it. Closing the form sends
// what is not sent yet, and the panel of the draft, or its form opened again, waits for that request (`pendingSaveOf`).

// How long after the last key the draft is sent.
const SAVE_AFTER_MS = 600;

// The requests of closed forms that have not answered yet, by the id of the draft.
const pendingSaves = new Map<string, Promise<unknown>>();

/** The request a closed form of this draft still waits for; undefined when there is none. */
export function pendingSaveOf(documentId: string): Promise<unknown> | undefined {
  return pendingSaves.get(documentId);
}

function keepPending(documentId: string, save: Promise<unknown>): void {
  pendingSaves.set(documentId, save);
  void save.finally(() => {
    if (pendingSaves.get(documentId) === save) pendingSaves.delete(documentId);
  });
}

export type DraftChanges = Partial<Omit<DraftValues, 'lines' | 'counterpartyId' | 'number'>>;

export interface Draft {
  readonly values: DraftValues;
  /** „№“ as it is typed; it is kept when its field is left. */
  readonly numberText: string;
  /** The draft as the api keeps it: the sums, the counterparty, the warnings and what remains before „Издай“. */
  readonly saved: SalesDocument;
  /** Something typed is not kept yet. */
  readonly unsaved: boolean;
  /** The last request failed (no network, a refusal): what is typed stays and is sent again with the next change. */
  readonly failed: string | null;
  /** Why the api refused the number written, e.g. „Номер 0000000112 вече е на друг документ“. */
  readonly numberError: string | null;
  /**
   * The number written is a gap of the sequence: the api has not taken it and says so (`message`). It waits for
   * `takeGap` or `keepNumber`.
   */
  readonly gap: { readonly number: string; readonly message: string } | null;
  /** A colleague changed the draft meanwhile: the form shows theirs. */
  readonly changedMeanwhile: boolean;
  /**
   * The written lines whose VAT the api moved after a new counterparty, in the order of the lines. They stay until
   * `seeVatNotices`; the one of a line is over sooner when the line is removed or the person chooses its VAT again.
   */
  readonly vatNotices: readonly ShownVatNotice[];
  /** „Разбрах“: the person has seen the notices. */
  readonly seeVatNotices: () => void;
  readonly change: (changes: DraftChanges) => void;
  readonly changeLine: (index: number, line: DraftLineValues) => void;
  /** Changes the line with this key as it is now, after an answer that came later; none when it was removed. */
  readonly updateLine: (key: string, update: (line: DraftLineValues) => DraftLineValues) => void;
  /** „Ред“: a line with nothing written, with this VAT. */
  readonly addLine: (vatTreatmentId: string) => void;
  /** The VAT of several lines at once (the VAT of the document in draft-form.tsx): the lines as they are to be. */
  readonly setLines: (lines: readonly DraftLineValues[]) => void;
  readonly removeLine: (index: number) => void;
  /** A new counterparty is kept at once: the api moves the VAT of the lines after it. */
  readonly setCounterparty: (counterpartyId: string) => void;
  readonly setNumber: (text: string) => void;
  /** The field of the number is left: the number is kept at once, as it is typed. */
  readonly commitNumber: () => void;
  /** The person saw the warning and takes the number that fills a gap: it is kept at once. */
  readonly takeGap: () => void;
  /** The person leaves the gap: the field shows the number the draft has again. */
  readonly keepNumber: () => void;
  /** Sends what is not sent yet; the draft as the api keeps it after that, or null when it could not be kept. */
  readonly flush: () => Promise<SalesDocument | null>;
  /** The draft as a colleague left it, from the answer of a refused request: the form shows theirs. */
  readonly adopt: (current: SalesDocument) => void;
  /** The draft is issued or deleted: nothing more is sent for it. */
  readonly stop: () => void;
}

interface Saver {
  values: DraftValues;
  saved: SalesDocument;
  dirty: boolean;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: Promise<boolean> | null;
  refusedNumber: string | null;
  /** The number the person confirmed to take though it fills a gap. */
  gapNumber: string | null;
  vatNotices: readonly VatNotice[];
  /** The form is closed: what an answer says after that has no form to be shown in. */
  closed: boolean;
  stopped: boolean;
}

// The lines as they stay after an answer: the VAT of a line is the api's (it moves the lines after a new counterparty)
// unless the user chose another one while the request travelled.
function withServerVat(current: DraftValues, sent: DraftValues, answer: SalesDocument): DraftValues {
  const lines = current.lines.map((line, index) => {
    const before = sent.lines[index];
    const kept = answer.lines[index];
    if (before === undefined || kept === undefined || before.key !== line.key || before.vatTreatmentId !== line.vatTreatmentId) return line;
    return line.vatTreatmentId === kept.vatTreatmentId ? line : { ...line, vatTreatmentId: kept.vatTreatmentId };
  });
  return lines.every((line, index) => line === current.lines[index]) ? current : { ...current, lines };
}

export function useDraft(companyId: string, document: SalesDocument): Draft {
  const [values, setValues] = useState(() => valuesOf(document));
  const [saved, setSaved] = useState(document);
  const [unsaved, setUnsaved] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [numberError, setNumberError] = useState<string | null>(null);
  const [gap, setGap] = useState<Draft['gap']>(null);
  const [changedMeanwhile, setChangedMeanwhile] = useState(false);
  const [vatNotices, setVatNotices] = useState<readonly VatNotice[]>([]);
  // The number as it is typed; it joins the values when its field is left.
  const [numberText, setNumberText] = useState(document.number);
  // What the requests read and write: it lives as long as the form and is never rendered.
  const [s] = useState<Saver>(() => ({ values, saved: document, dirty: false, timer: null, inFlight: null, refusedNumber: null, gapNumber: null, vatNotices: [], closed: false, stopped: false }));

  function show(next: DraftValues): void {
    s.values = next;
    setValues(next);
  }

  // The draft as a colleague left it, or as it is after it was issued elsewhere: the cache holds it, the panel shows it.
  function adopt(current: SalesDocument): void {
    s.saved = current;
    s.dirty = false;
    s.refusedNumber = null;
    s.gapNumber = null;
    queryClient.setQueryData(salesDocumentKeys.one(companyId, current.id), current);
    setSaved(current);
    setNumberError(null);
    setGap(null);
    if (current.status === 'draft') {
      show(valuesOf(current));
      setNumberText(current.number);
      setChangedMeanwhile(true);
    }
  }

  // The api moved the VAT of written lines after a new counterparty: the form keeps that until the person has seen it.
  // An answer that comes after the form is closed has no form: it is said in a notification that stays until closed.
  function said(sent: DraftValues, answer: SalesDocument): void {
    if (answer.vatChanges.length === 0) return;
    if (s.closed) {
      for (const { line, from, to } of answer.vatChanges) toast(t('invoices.vatMoved', { n: line + 1, from: from.title, to: to.title }), { duration: Infinity, closeButton: true });
      return;
    }
    s.vatNotices = vatNoticesAfter(s.vatNotices, sent, answer);
    setVatNotices(s.vatNotices);
  }

  async function send(): Promise<boolean> {
    const sent = s.values;
    s.dirty = false;
    try {
      const answer = await changeSalesDocument(companyId, s.saved.id, changeOf(sent, s.saved, s.refusedNumber, s.gapNumber));
      s.saved = answer;
      setSaved(answer);
      setFailed(null);
      said(sent, answer);
      const asked = sent.number.trim();
      const fillsGap = answer.warnings.find((warning) => warning.code === 'NUMBER_FILLS_GAP');
      // The number went with this change and was not refused: what the api said of it before is over.
      if (asked !== s.refusedNumber) setNumberError(null);
      if (asked === answer.number) {
        s.refusedNumber = null;
        s.gapNumber = null;
        setNumberError(null);
        setGap(null);
      } else if (fillsGap !== undefined && s.values.number.trim() === asked) {
        // The number is a gap: the draft keeps the one it had until the person takes the gap.
        setGap({ number: asked, message: fillsGap.message });
      }
      show(withServerVat(s.values, sent, answer));
      return true;
    } catch (error) {
      if (!(error instanceof ApiError)) {
        s.dirty = true;
        setFailed(t('invoices.notKept'));
        return false;
      }
      const number = error.fields.find((field) => field.path === 'number');
      if (error.code === 'VALIDATION_FAILED' && number !== undefined && s.refusedNumber !== sent.number.trim()) {
        // The number is refused, the rest of the draft is not: it is sent again without the number.
        s.refusedNumber = sent.number.trim();
        setNumberError(number.message);
        return send();
      }
      const current = error.details['current'];
      if (error.code === 'VERSION_CONFLICT' && typeof current === 'object' && current !== null) {
        adopt(current as SalesDocument);
        return false;
      }
      if (error.code === 'ALREADY_ISSUED' || error.status === 404) {
        s.stopped = true;
        void queryClient.invalidateQueries({ queryKey: salesDocumentKeys.one(companyId, s.saved.id) });
        return false;
      }
      s.dirty = true;
      setFailed(error.fields[0]?.message ?? error.message);
      return false;
    }
  }

  // One request at a time: what is typed while one travels goes with the next, at the version of its answer.
  function save(): Promise<boolean> {
    if (s.timer !== null) clearTimeout(s.timer);
    s.timer = null;
    if (s.inFlight !== null) return s.inFlight.then((kept) => (kept && s.dirty ? save() : kept));
    if (!s.dirty || s.stopped) return Promise.resolve(!s.dirty);
    const request = send().finally(() => {
      s.inFlight = null;
      setUnsaved(s.dirty);
    });
    s.inFlight = request;
    return request.then((kept) => (kept && s.dirty && !s.stopped ? save() : kept));
  }

  function edit(next: DraftValues, at: 'soon' | 'now'): void {
    if (s.stopped) return;
    show(next);
    s.dirty = true;
    setUnsaved(true);
    if (s.timer !== null) clearTimeout(s.timer);
    s.timer = null;
    if (at === 'now') void save();
    else s.timer = setTimeout(() => void save(), SAVE_AFTER_MS);
  }

  // The form closes: what is not sent yet is sent, and the panel of this draft, or its form opened again,
  // waits for the answer.
  // Once, when the form closes: `save` reads only the saver, which lives as long as the form.
  useEffect(() => {
    // Open again after the cleanup React runs once on a fresh mount in development (StrictMode).
    s.closed = false;
    return () => {
      s.closed = true;
      if (s.stopped || (!s.dirty && s.inFlight === null)) return;
      keepPending(s.saved.id, save());
    };
  }, []);

  return {
    values,
    numberText,
    saved,
    unsaved,
    failed,
    numberError,
    gap,
    changedMeanwhile,
    vatNotices: vatNoticesShown(vatNotices, values.lines),
    seeVatNotices: () => {
      s.vatNotices = [];
      setVatNotices([]);
    },
    change: (changes) => {
      // A number refused for the order of the dates is asked again with the new date of issue: the answer says what
      // holds now (taken, a gap to confirm, or refused again).
      if (changes.issueDate !== undefined && changes.issueDate !== s.values.issueDate) s.refusedNumber = null;
      edit({ ...s.values, ...changes }, 'soon');
    },
    changeLine: (index, line) => edit({ ...s.values, lines: s.values.lines.map((old, i) => (i === index ? line : old)) }, 'soon'),
    updateLine: (key, update) => {
      const line = s.values.lines.find((old) => old.key === key);
      if (line === undefined) return;
      const next = update(line);
      if (next !== line) edit({ ...s.values, lines: s.values.lines.map((old) => (old.key === key ? next : old)) }, 'soon');
    },
    addLine: (vatTreatmentId) => edit({ ...s.values, lines: [...s.values.lines, emptyLine(vatTreatmentId)] }, 'soon'),
    setLines: (lines) => edit({ ...s.values, lines }, 'soon'),
    removeLine: (index) => edit({ ...s.values, lines: s.values.lines.filter((_line, i) => i !== index) }, 'now'),
    setCounterparty: (counterpartyId) => edit({ ...s.values, counterpartyId }, 'now'),
    setNumber: (text) => {
      setNumberError(null);
      setGap(null);
      setNumberText(text);
    },
    commitNumber: () => {
      // An emptied field is the number the draft has.
      // The number goes as it is typed: one that is not ten digits is refused by the api, never made ten here.
      const number = numberText.trim() || s.saved.number;
      setNumberText(number);
      s.refusedNumber = null;
      s.gapNumber = null;
      if (number !== s.values.number || number !== s.saved.number) edit({ ...s.values, number }, 'now');
    },
    takeGap: () => {
      if (gap === null) return;
      s.gapNumber = gap.number;
      edit({ ...s.values, number: gap.number }, 'now');
    },
    keepNumber: () => {
      setGap(null);
      setNumberText(s.saved.number);
      // Nothing to send: the draft never took the other number.
      show({ ...s.values, number: s.saved.number });
    },
    adopt,
    flush: () => save().then((kept) => (kept ? s.saved : null)),
    stop: () => {
      s.stopped = true;
      s.dirty = false;
      if (s.timer !== null) clearTimeout(s.timer);
      s.timer = null;
    },
  };
}
