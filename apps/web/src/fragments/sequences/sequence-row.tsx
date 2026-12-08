import { useEffect, useId, useRef, useState } from 'react';
import { isStartNumberSet } from '../../services/sequences';
import type { NumberSequence } from '../../services/sequences';
import { SequenceStatus } from './sequence-status';
import { StartNumberForm } from './start-number-form';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/card';
import { t } from '../../i18n/t';

interface SequenceRowProps {
  readonly companyId: string;
  readonly sequence: NumberSequence;
}

// One sequence of the company (INV-161, the table of the states): without a start number, the form that sets it; with
// one, the last issued and the next number. After the number is set, the focus moves to the new state, because the
// field and the button it was on are gone (ADR-001 §16).
export function SequenceRow({ companyId, sequence }: SequenceRowProps) {
  const headingId = useId();
  const status = useRef<HTMLDivElement>(null);
  const [justSet, setJustSet] = useState(false);
  const set = isStartNumberSet(sequence);

  useEffect(() => {
    if (justSet && set) status.current?.focus();
  }, [justSet, set]);

  return (
    <section aria-labelledby={headingId}>
      <Card className="gap-4">
        <CardHeader>
          <CardTitle>
            <h2 id={headingId} className="text-base font-semibold">
              {t(`sequence.labels.${sequence.kind}`)}
            </h2>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {set ? (
            <SequenceStatus ref={status} sequence={sequence} />
          ) : (
            <StartNumberForm companyId={companyId} sequence={sequence} onSet={() => setJustSet(true)} />
          )}
        </CardContent>
      </Card>
    </section>
  );
}
