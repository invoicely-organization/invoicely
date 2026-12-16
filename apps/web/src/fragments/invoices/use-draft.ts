import { useEffect, useState } from 'react';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import { queryClient } from '../../services/query-client';
import { changeSalesDocument, salesDocumentKeys, type SalesDocument } from '../../services/sales-documents';
import { changeOf, emptyLine, paddedNumber, valuesOf, type DraftLineValues, type DraftValues } from './invoice-values';

// A draft in the panel keeps itself: there is no „Запази“. What is typed is held here and sent to the api a moment
// after the last key (one request at a time, each with the version of the answer before it); a new counterparty and a
// new number are sent at once. The answer is the draft as the api keeps it, with its sums, the VAT of its lines and
// what remains before „Издай“: the panel shows those, nothing of them is worked out here. Closing the panel sends
// what is not sent yet, and a panel opened again waits for that request (`pendingSaveOf`).

// How long after the last key the draft is sent.
const SAVE_AFTER_MS = 600;

// The requests of closed panels that have not answered yet, by the id of the draft.
const pendingSaves = new Map<string, Promise<unknown>>();

/** The request a closed panel of this draft still waits for; undefined when there is none. */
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
  /** A colleague changed the draft meanwhile: the panel shows theirs. */
  readonly changedMeanwhile: boolean;
  readonly change: (changes: DraftChanges) => void;
  readonly changeLine: (index: number, line: DraftLineValues) => void;
  /** „Ред“: a line with nothing written, with this VAT. */
  readonly addLine: (vatTreatmentId: string) => void;
  readonly removeLine: (index: number) => void;
  /** A new counterparty is kept at once: the api moves the VAT of the lines after it. */
  readonly setCounterparty: (counterpartyId: string) => void;
  readonly setNumber: (text: string) => void;
  /** The field of the number is left: a number typed short becomes its ten digits and is kept at once. */
  readonly commitNumber: () => void;
  /** Sends what is not sent yet; the draft as the api keeps it after that, or null when it could not be kept. */
  readonly flush: () => Promise<SalesDocument | null>;
  /** The draft as a colleague left it, from the answer of a refused request: the panel shows theirs. */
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
  const [changedMeanwhile, setChangedMeanwhile] = useState(false);
  // The number as it is typed; it joins the values when its field is left.
  const [numberText, setNumberText] = useState(document.number);
  // What the requests read and write: it lives as long as the panel and is never rendered.
  const [s] = useState<Saver>(() => ({ values, saved: document, dirty: false, timer: null, inFlight: null, refusedNumber: null, stopped: false }));

  function show(next: DraftValues): void {
    s.values = next;
    setValues(next);
  }

  // The draft as a colleague left it, or as it is after it was issued elsewhere: the cache holds it, the panel shows it.
  function adopt(current: SalesDocument): void {
    s.saved = current;
    s.dirty = false;
    s.refusedNumber = null;
    queryClient.setQueryData(salesDocumentKeys.one(companyId, current.id), current);
    setSaved(current);
    setNumberError(null);
    if (current.status === 'draft') {
      show(valuesOf(current));
      setNumberText(current.number);
      setChangedMeanwhile(true);
    }
  }

  async function send(): Promise<boolean> {
    const sent = s.values;
    s.dirty = false;
    try {
      const answer = await changeSalesDocument(companyId, s.saved.id, changeOf(sent, s.saved, s.refusedNumber));
      s.saved = answer;
      setSaved(answer);
      setFailed(null);
      if (sent.number.trim() === answer.number) {
        s.refusedNumber = null;
        setNumberError(null);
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

  // The panel closes (or another document opens in it): what is not sent yet is sent, and the next panel of this draft
  // waits for the answer.
  // Once, when the panel closes: `save` reads only the saver, which lives as long as the panel.
  useEffect(
    () => () => {
      if (s.stopped || (!s.dirty && s.inFlight === null)) return;
      keepPending(s.saved.id, save());
    },
    [],
  );

  return {
    values,
    numberText,
    saved,
    unsaved,
    failed,
    numberError,
    changedMeanwhile,
    change: (changes) => edit({ ...s.values, ...changes }, 'soon'),
    changeLine: (index, line) => edit({ ...s.values, lines: s.values.lines.map((old, i) => (i === index ? line : old)) }, 'soon'),
    addLine: (vatTreatmentId) => edit({ ...s.values, lines: [...s.values.lines, emptyLine(vatTreatmentId)] }, 'soon'),
    removeLine: (index) => edit({ ...s.values, lines: s.values.lines.filter((_line, i) => i !== index) }, 'now'),
    setCounterparty: (counterpartyId) => edit({ ...s.values, counterpartyId }, 'now'),
    setNumber: (text) => {
      setNumberError(null);
      setNumberText(text);
    },
    commitNumber: () => {
      // An emptied field is the number the draft has.
      const number = paddedNumber(numberText) || s.saved.number;
      setNumberText(number);
      s.refusedNumber = null;
      if (number !== s.values.number || number !== s.saved.number) edit({ ...s.values, number }, 'now');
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
