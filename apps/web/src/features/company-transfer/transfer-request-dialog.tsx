import { type FormEvent, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { transferEmailSchema } from '@invoicely/shared';
import { transferKeys } from '../../entities/company-transfer';
import { ApiError, useIntent } from '../../shared/api';
import { createCompanyTransfer } from '../../shared/api/generated';
import { DialogActions, FormField, useRunOnce } from '../../shared/components';
import { Button } from '../../shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '../../shared/ui/dialog';
import { Input } from '../../shared/ui/input';
import { toast } from '../../shared/ui/sonner';
import { companyTransferTexts } from './texts';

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
    const parsed = transferEmailSchema.safeParse(email);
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
        toast.success(companyTransferTexts.sent(created.toEmail));
      } catch (failure) {
        // A message of the api is Bulgarian and shown as it is (ADR-001 §14); anything else (a network failure) gets ours.
        setError(
          failure instanceof ApiError
            ? (failure.fields.find((f) => f.path === 'email')?.message ?? failure.message)
            : companyTransferTexts.failed,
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
          {companyTransferTexts.move}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{companyTransferTexts.move}</DialogTitle>
          <DialogDescription>{companyTransferTexts.intro(companyName)}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" noValidate onSubmit={onSubmit}>
          {/* Not "email": the form of the data of the company under the dialog has a field of that name. */}
          <FormField name="transfer-email" label={companyTransferTexts.email} error={error}>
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
            actionLabel={companyTransferTexts.send}
            cancelLabel={companyTransferTexts.close}
            pending={once.pending}
            onCancel={() => onOpenChange(false)}
          />
        </form>
      </DialogContent>
    </Dialog>
  );
}
