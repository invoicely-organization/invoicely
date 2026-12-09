import { useRef, useState } from 'react';
import { EIK_FORMAT, isValidEik } from '@invoicely/shared';
import { lookupEik } from '../../services/generated';
import { foundOf, type EikFound } from '../../services/companies';

interface EikLookupState {
  /** The answer for the ЕИК that is in the field now; null before one, while it is asked and for a wrong ЕИК. */
  readonly found: EikFound | null;
  readonly pending: boolean;
  /** Called with every change of the field; answers through `onInvalid` or `onFound` when the ЕИК is whole. */
  readonly lookup: (eik: string) => void;
  /** The answer already had for an ЕИК (INV-228 К5: the company of VIES chosen in „Контрагент“), taken without a new question. */
  readonly accept: (found: EikFound) => void;
}

// The lookup of „Нов контрагент“ by ЕИК (INV-223 К4, К5), with no button: as soon as the field holds 9 or 13 digits
// the check digit is checked here (the rule of the contract) and a right ЕИК is asked from the api
// (GET /registry/eik/{eik}: VIES, at most 5 s).
export function useEikLookup(onInvalid: () => void, onFound: (found: EikFound) => void): EikLookupState {
  const [found, setFound] = useState<EikFound | null>(null);
  const [pending, setPending] = useState(false);
  const current = useRef('');

  function lookup(text: string): void {
    const eik = text.trim();
    current.current = eik;
    setFound(null);
    setPending(false);
    if (!EIK_FORMAT.test(eik)) return;
    if (!isValidEik(eik)) return onInvalid();
    setPending(true);
    void lookupEik(eik)
      // An api that does not answer is the same for the user as a VIES that does not (`foundOf`): typed by hand.
      .catch(() => null)
      .then((answer) => {
        // A late answer for an ЕИК that is no longer in the field is dropped.
        if (current.current !== eik) return;
        setPending(false);
        if (answer !== null && !answer.valid) return onInvalid();
        const result = foundOf(eik, answer);
        setFound(result);
        onFound(result);
      });
  }

  function accept(result: EikFound): void {
    current.current = result.eik;
    setPending(false);
    setFound(result);
    onFound(result);
  }

  return { found, pending, lookup, accept };
}
