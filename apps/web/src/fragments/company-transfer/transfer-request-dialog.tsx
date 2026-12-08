import { type FormEvent, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { emailSchema } from '@invoicely/shared';
import { transferKeys } from '../../services/transfers';
import { ApiError } from '../../helpers/api-error';
import { useIntent } from '../../services/use-intent';
import { createCompanyTransfer } from '../../services/generated';
import { DialogActions } from '../../components/dialog-actions';
import { useRunOnce } from '../../components/use-run-once';
import { FormField } from '../../components/form-field';
import { Button } from '../../components/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../components/modal';
import { Input } from '../../components/input';
import { toast } from '../../components/toast';
import { t } from '../../i18n/t';

interface TransferRequestDialogProps {
  readonly companyId: string;
  readonly companyName: string;
}

// "Премести в друга кантора" (INV-87 К1, К2, К3, К15, К16): one question, the email of a member of the other workspace,
// one main action. The field is checked by the schema of the contract; the api answers the rest (К2: under the field;
// К3: its message under the field too). The dialog stays open on an error and closes on success, with the toast; the
// pending request then takes the place of the link. "Отказ" and Esc close it and send nothing. A double click sends one
// request with one Idempotency-Key (ADR-001 §11).
export function TransferRequestDialog({ companyId, companyName }: TransferRequestDialogProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const once = useRunOnce();
  const intent = useIntent({ companyId, email: email.trim() });

  function onOpenChange(next: boolean): void {
    setOpen(next);
    if (next) return;
    setEmail('');
    setError(undefined);
  }

  async function send(): Promise<void> {
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    await once.run(async () => {
      setError(undefined);
      try {
        const created = await createCompanyTransfer(companyId, { email: parsed.data }, { 'Idempotency-Key': intent.key });
        intent.complete();
        queryClient.setQueryData(transferKeys.ofCompany(companyId), { items: [created], nextCursor: null });
        void queryClient.invalidateQueries({ queryKey: transferKeys.ofCompany(companyId) });
        onOpenChange(false);
        toast.success(t('companyTransfer.sent', { email: created.toEmail }));
      } catch (failure) {
        // A message of the api is Bulgarian and shown as it is (ADR-001 §14); anything else (a network failure) gets ours.
        setError(
          failure instanceof ApiError
            ? (failure.fields.find((f) => f.path === 'email')?.message ?? failure.message)
            : t('companyTransfer.failed'),
        );
      }
    });
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void send();
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>
        <Button type="button" variant="link" className="self-start px-0">
          {t('companyTransfer.move')}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('companyTransfer.move')}</DialogTitle>
          <DialogDescription>{t('companyTransfer.intro', { company: companyName })}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
          {/* Not "email": the form of the data of the company under the dialog has a field of that name. */}
          <FormField name="transfer-email" label={t('companyTransfer.email')} error={error}>
            <Input
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(undefined);
              }}
            />
          </FormField>
          <DialogActions
            actionLabel={t('companyTransfer.send')}
            cancelLabel={t('companyTransfer.close')}
            pending={once.pending}
            onCancel={() => onOpenChange(false)}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
