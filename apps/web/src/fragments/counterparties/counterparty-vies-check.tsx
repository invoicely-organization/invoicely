import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/button';
import { StatusBadge } from '../../components/status-badge';
import { ApiError } from '../../helpers/api-error';
import { formatDateSofia, formatTimeSofia } from '../../helpers/date';
import { t } from '../../i18n/t';
import { counterpartyKeys, type Counterparty } from '../../services/counterparties';
import { checkCounterpartyVies } from '../../services/generated';
import { useIntent } from '../../services/use-intent';

interface CounterpartyViesCheckProps {
  readonly companyId: string;
  readonly counterparty: Counterparty;
}

// The check of the VAT number in VIES, under the number on the card (INV-223 К11): the last answer with its day and
// hour, and „Провери във VIES“, which asks again. The api keeps every answer as evidence (INV-143); when VIES does not
// answer nothing is kept and the line says to try again.
export function CounterpartyViesCheck({ companyId, counterparty }: CounterpartyViesCheckProps) {
  const queryClient = useQueryClient();
  const intent = useIntent(counterparty.vatNumber);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const inFlight = useRef(false);
  const last = counterparty.lastViesCheck;

  async function check(): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFailure(null);
    try {
      const { valid, checkedAt, returnedName } = await checkCounterpartyVies(companyId, counterparty.id, { 'Idempotency-Key': intent.key });
      queryClient.setQueryData<Counterparty>(counterpartyKeys.one(companyId, counterparty.id), (cached) =>
        cached === undefined ? cached : { ...cached, lastViesCheck: { valid, checkedAt, returnedName } },
      );
    } catch (error) {
      // What the api says for a number it cannot check; VIES that does not answer, and an api that does not, read the same.
      const refused = error instanceof ApiError && error.status < 500;
      setFailure(refused ? error.message : t('counterparties.viesRetry'));
    } finally {
      // The next press is a new check, with a key of its own.
      intent.complete();
      inFlight.current = false;
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5" aria-live="polite">
      {failure !== null && <StatusBadge tone="warning" label={failure} />}
      {failure === null && last !== null && (
        <StatusBadge
          tone={last.valid ? 'success' : 'error'}
          label={t(last.valid ? 'counterparties.viesValid' : 'counterparties.viesInvalid', {
            date: formatDateSofia(last.checkedAt),
            time: formatTimeSofia(last.checkedAt),
          })}
        />
      )}
      <Button type="button" variant="link" size="inline" disabled={pending} aria-busy={pending} onClick={() => void check()}>
        {t('counterparties.viesCheck')}
      </Button>
    </div>
  );
}
