import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { emailSchema } from '@invoicely/shared';
import { teamKeys } from '../../services/team';
import { ApiError } from '../../helpers/api-error';
import { useIntent } from '../../services/use-intent';
import { createInvitation } from '../../services/generated';
import type { CreateInvitation201 } from '../../services/generated/model';
import { FormField } from '../../components/form-field';
import { formatDateSofia } from '../../helpers/date';
import { Alert, AlertDescription, AlertTitle } from '../../components/alert';
import { Button } from '../../components/button';
import { Input } from '../../components/input';
import { toast } from '../../components/sonner';
import { t } from '../../i18n/t';

// INV-85, the table "Поле": the email is required and valid; `emailSchema` of the contract, the one the api checks.
type CreatedInvitation = CreateInvitation201;

interface TeamInviteFormProps {
  readonly workspaceId: string;
}

// "Покани" (К1, К2): only the email, no choice of companies or rights (in v1 the invitee gets the rights of the one who
// invites). The answer is the link with "Копирай линка" and "Важи до"; in M1 the one who invites sends it himself, and
// the link is shown only now, because the database keeps only the hash of its token (К3). A double click sends one
// request, with one Idempotency-Key (ADR-001 §11).
export function TeamInviteForm({ workspaceId }: TeamInviteFormProps) {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | undefined>(undefined);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const intent = useIntent({ workspaceId, email: email.trim() });

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (inFlight.current) return;
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t('teamInvite.invalidEmail'));
      return;
    }
    inFlight.current = true;
    setPending(true);
    setError(undefined);
    try {
      const answer = await createInvitation(workspaceId, { email: parsed.data }, { 'Idempotency-Key': intent.key });
      setCreated(answer);
      setEmail('');
      intent.complete();
      void queryClient.invalidateQueries({ queryKey: teamKeys.invitations(workspaceId) });
    } catch (failure) {
      // A message of the api is Bulgarian and shown as it is, under the field (ADR-001 §14: "… вече е в екипа",
      // "Невалиден имейл"); anything else (a network failure) gets ours.
      if (failure instanceof ApiError) {
        setError(failure.fields.find((f) => f.path === 'email')?.message ?? failure.message);
      } else {
        setError(t('teamInvite.notInvited'));
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function copy(link: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      toast.success(t('teamInvite.copied'));
    } catch {
      toast.error(t('teamInvite.notCopied'));
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-wrap items-start gap-2" noValidate onSubmit={(e) => void submit(e)}>
        <div className="min-w-0 flex-1 basis-64">
          <FormField name="invite-email" label={t('teamInvite.email')} error={error}>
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
        </div>
        <Button type="submit" className="mt-6" aria-disabled={pending} aria-busy={pending}>
          {t('teamInvite.invite')}
        </Button>
      </form>
      {created !== null && (
        <Alert variant="success" role="status">
          <AlertTitle className="col-start-1">{t('teamInvite.linkFor', { email: created.email })}</AlertTitle>
          <AlertDescription className="col-start-1 w-full justify-items-stretch gap-3">
            <p>{t('teamInvite.sendYourself')}</p>
            <Input readOnly value={created.link} aria-label={t('teamInvite.link')} onFocus={(e) => e.target.select()} />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="inverse" onClick={() => void copy(created.link)}>
                {t('teamInvite.copyLink')}
              </Button>
              <span className="text-sm">{t('teamInvite.validUntil', { date: formatDateSofia(created.expiresAt) })}</span>
            </div>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
