import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { startNumberSchema } from '@invoicely/shared';
import type { NumberSequence, SequenceList } from '../../services/sequences';
import { sequenceKeys } from '../../services/sequences';
import { ApiError } from '../../helpers/api-error';
import { useSetSequenceStartNumber } from '../../services/generated';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { FormField } from '../../components/form-field';
import { Button } from '../../components/button';
import { Input } from '../../components/input';
import { toast } from '../../components/sonner';
import { t } from '../../i18n/t';

// The width of a sequence number (ADR-009 §1: 10 digits with leading zeros).
const NUMBER_DIGITS = 10;

interface StartNumberFormProps {
  readonly companyId: string;
  readonly sequence: NumberSequence;
  /** Called after the start number is set; the row then shows the sequence as set. */
  readonly onSet?: () => void;
}

// The start number of a sequence without one (INV-161; ADR-009 §4): the field with the suggestion, "Задай", and the
// confirmation, because the number is set once and never changed. The check of the field is the schema of the contract
// (К2); the api answers the rest: 422 START_NUMBER_TOO_LOW under the field (К6), 409 START_NUMBER_ALREADY_SET as a
// notification and the real state of the sequence (К5).
export function StartNumberForm({ companyId, sequence, onSet }: StartNumberFormProps) {
  const queryClient = useQueryClient();
  const mutation = useSetSequenceStartNumber();
  const [value, setValue] = useState(sequence.suggestedStartNumber ?? '');
  const [error, setError] = useState<string | undefined>(undefined);
  const [confirming, setConfirming] = useState(false);

  // Agent notes: the number in the dialog is the typed text padded with zeros on the left; text, not arithmetic.
  const firstNumber = value.trim().padStart(NUMBER_DIGITS, '0');

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const parsed = startNumberSchema.safeParse(value.trim());
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    setError(undefined);
    setConfirming(true);
  }

  async function confirm(): Promise<void> {
    try {
      const saved = await mutation.mutateAsync({
        companyId,
        kind: sequence.kind,
        data: { startNumber: value.trim(), version: sequence.version },
      });
      queryClient.setQueryData<SequenceList>(sequenceKeys.list(companyId), (old) =>
        old === undefined ? old : { ...old, items: old.items.map((s) => (s.kind === saved.kind ? saved : s)) },
      );
      onSet?.();
    } catch (failure) {
      if (failure instanceof ApiError && (failure.code === 'START_NUMBER_ALREADY_SET' || failure.code === 'VERSION_CONFLICT')) {
        // Someone set the number meanwhile: say so and show the sequence as it is now.
        toast.error(failure.message);
        await queryClient.invalidateQueries({ queryKey: sequenceKeys.list(companyId) });
      } else {
        // A message of the api is Bulgarian and shown as it is (ADR-001 §14); anything else (a network failure) gets ours.
        setError(failure instanceof ApiError ? failure.message : t('sequenceStart.notSet'));
      }
    }
  }

  return (
    <form className="flex flex-col gap-3" noValidate onSubmit={onSubmit}>
      <p className="text-sm text-muted-foreground">{t('sequence.notSet')}</p>
      <div className="flex flex-wrap items-start gap-2">
        <div className="w-48">
          <FormField name={`${sequence.kind}.startNumber`} label={t('sequenceStart.field')} error={error}>
            <Input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(undefined);
              }}
            />
          </FormField>
        </div>
        <Button type="submit" className="mt-6">
          {t('sequenceStart.set')}
        </Button>
      </div>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('sequenceStart.confirmTitle')}
        description={t('sequenceStart.confirmDescription', { number: firstNumber })}
        actionLabel={t('sequenceStart.set')}
        onConfirm={confirm}
      />
    </form>
  );
}
