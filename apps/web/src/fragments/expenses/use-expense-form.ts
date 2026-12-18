import { useEffect, useRef, useState } from 'react';
import { EIK_FIELDS } from '@invoicely/shared';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from '../../components/toast';
import { ApiError } from '../../helpers/api-error';
import { t } from '../../i18n/t';
import { confirmExpense, dismissProblem, expenseKeys, rescanExpense, saveExpense, type Expense, type ExpenseValues } from '../../services/expenses';

// The form of an expense keeps itself: there is no „Запази“. What is typed is held here and sent to the api a moment
// after the last key, one request at a time, each with the version of the answer before it. The answer is the expense
// as the api keeps it, with what is flagged and the check of its supplier: the form shows those, nothing of them is
// worked out here. A refusal for the version (another person changed the expense) brings the expense as it is now, and
// the form starts from it. Closing the form sends what is not sent yet.

// How long after the last key the form is sent.
const SAVE_AFTER_MS = 600;

/** The form of an expense as it is typed, from the expense as the api gave it. */
export function valuesOf(expense: Expense): ExpenseValues {
  return {
    supplierName: expense.supplierName,
    supplierEik: expense.supplierEik,
    supplierVatNumber: expense.supplierVatNumber,
    supplierCountry: expense.supplierCountry,
    supplierIban: expense.supplierIban,
    supplierStreet: expense.supplierStreet,
    supplierStreetNumber: expense.supplierStreetNumber,
    supplierCity: expense.supplierCity,
    supplierPostalCode: expense.supplierPostalCode,
    supplierRegion: expense.supplierRegion,
    recipientName: expense.recipientName,
    recipientEik: expense.recipientEik,
    recipientVatNumber: expense.recipientVatNumber,
    kind: expense.kind,
    number: expense.number,
    issueDate: expense.issueDate,
    taxEventDate: expense.taxEventDate,
    receivedDate: expense.receivedDate,
    dueDate: expense.dueDate,
    description: expense.description,
    correctedNumber: expense.correctedNumber,
    correctedIssueDate: expense.correctedIssueDate,
    currency: expense.currency,
    lines: expense.lines.map((line) => ({ ...line })),
    grossCents: expense.grossCents,
  };
}

function isExpense(value: unknown): value is Expense {
  return typeof value === 'object' && value !== null && 'version' in value && 'problems' in value && 'lines' in value;
}

export interface ExpenseForm {
  /** The expense as the api keeps it: what is flagged, the check of the supplier, the pages. */
  readonly saved: Expense;
  readonly values: ExpenseValues;
  /** A request travels, or something typed waits to be sent. */
  readonly saving: boolean;
  readonly change: (patch: Partial<ExpenseValues>) => void;
  /** „Вярно е“ on a warning: what is typed is sent first. */
  readonly dismiss: (problemId: string) => void;
  /** „Потвърди“: what is typed is sent first, and the expense is confirmed only as the api then keeps it. */
  readonly confirm: (onConfirmed: () => void) => void;
  /** „Сканирай наново“: what the scan reads takes the place of what the form holds, the typed too. */
  readonly rescan: () => void;
  /**
   * Another action on the expense („Отхвърли“, „Премести във …“): what is typed is sent first, then `work` runs with
   * the version the api has. It gives the expense as it is after it, or nothing when the expense is gone from here.
   * The promise ends when the action does, and is refused with its error.
   */
  readonly act: (work: (version: number) => Promise<Expense | void>) => Promise<void>;
}

export function useExpenseForm(companyId: string, expense: Expense, onSaved: () => void): ExpenseForm {
  const cache = useQueryClient();
  const [saved, setSaved] = useState(expense);
  const [values, setValues] = useState(() => valuesOf(expense));
  const [waiting, setWaiting] = useState(0);

  const latest = useRef(values);
  const version = useRef(expense.version);
  // The form as the api has it, as a text: only another one is sent.
  const sent = useRef(JSON.stringify(values));
  const chain = useRef<Promise<void>>(Promise.resolve());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  const heard = useRef(onSaved);
  heard.current = onSaved;

  const take = (answer: Expense, replaceTyped: boolean) => {
    version.current = answer.version;
    cache.setQueryData(expenseKeys.one(companyId, answer.id), answer);
    heard.current();
    if (!alive.current) return;
    setSaved(answer);
    if (replaceTyped) {
      const typed = valuesOf(answer);
      latest.current = typed;
      sent.current = JSON.stringify(typed);
      setValues(typed);
    }
  };

  const failed = (error: unknown) => {
    const current = error instanceof ApiError && error.code === 'VERSION_CONFLICT' ? error.details['current'] : undefined;
    if (isExpense(current)) {
      toast.error(error instanceof ApiError ? error.message : t('form.actionFailed'));
      take(current, true);
      return;
    }
    toast.error(error instanceof ApiError ? error.message : t('form.actionFailed'));
  };

  // One request after another: each reads what is typed and the version when its turn comes.
  const run = (task: () => Promise<void>) => {
    setWaiting((n) => n + 1);
    chain.current = chain.current.then(task).catch(failed).finally(() => {
      if (alive.current) setWaiting((n) => n - 1);
    });
  };

  const send = async () => {
    const typed = latest.current;
    const text = JSON.stringify(typed);
    if (text === sent.current) return;
    const answer = await saveExpense(companyId, expense.id, version.current, typed);
    sent.current = text;
    take(answer, false);
    // An ЕИК the api filled or emptied (of a Bulgarian company it is the digits of its VAT number) is shown as the api
    // keeps it, unless the person typed in that field meanwhile. Nothing else typed is replaced.
    const filled: Partial<ExpenseValues> = {};
    for (const field of EIK_FIELDS) if (answer[field] !== typed[field] && latest.current[field] === typed[field]) filled[field] = answer[field];
    if (Object.keys(filled).length === 0 || !alive.current) return;
    sent.current = JSON.stringify({ ...typed, ...filled });
    latest.current = { ...latest.current, ...filled };
    setValues(latest.current);
  };

  const sendNow = () => {
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = null;
    run(send);
  };

  // Closing the form sends what is not sent yet.
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
        chain.current = chain.current.then(send).catch(failed);
      }
    };
  }, []);

  return {
    saved,
    values,
    saving: waiting > 0 || timer.current !== null,
    change: (patch) => {
      const next = { ...latest.current, ...patch };
      latest.current = next;
      setValues(next);
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(sendNow, SAVE_AFTER_MS);
    },
    dismiss: (problemId) => {
      sendNow();
      run(async () => take(await dismissProblem(companyId, expense.id, version.current, problemId), false));
    },
    confirm: (onConfirmed) => {
      sendNow();
      run(async () => {
        // What is typed did not reach the api (its refusal is said already): nothing other than what the person sees
        // is confirmed.
        if (JSON.stringify(latest.current) !== sent.current) return;
        take(await confirmExpense(cache, companyId, expense.id, version.current), false);
        onConfirmed();
      });
    },
    act: (work) => {
      sendNow();
      return new Promise<void>((resolve, reject) => {
        chain.current = chain.current.then(async () => {
          try {
            // As with „Потвърди“: what is typed did not reach the api, so nothing is done with another expense.
            if (JSON.stringify(latest.current) !== sent.current) throw new Error(t('form.actionFailed'));
            const answer = await work(version.current);
            if (answer !== undefined) version.current = answer.version;
            resolve();
          } catch (error) {
            const current = error instanceof ApiError && error.code === 'VERSION_CONFLICT' ? error.details['current'] : undefined;
            if (isExpense(current)) take(current, true);
            reject(error instanceof Error ? error : new Error(t('form.actionFailed')));
          }
        });
      });
    },
    rescan: () => {
      // What is typed is sent first, so the scan starts from the version the api has.
      sendNow();
      run(async () => take(await rescanExpense(cache, companyId, expense.id, version.current), false));
    },
  };
}
