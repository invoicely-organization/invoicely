import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { teamKeys } from '../../entities/team';
import { ApiError, apiFetch, useIntent } from '../../shared/api';
import { FormField } from '../../shared/components';
import { formatDateSofia } from '../../shared/date';
import { Alert, AlertDescription, AlertTitle } from '../../shared/ui/alert';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { toast } from '../../shared/ui/sonner';
import { teamInviteTexts } from './texts';

// INV-85, the table "Поле": the email is required and valid (the api checks the same).
const emailSchema = z
  .string()
  .trim()
  .min(1, { error: teamInviteTexts.required })
  .pipe(z.email({ error: teamInviteTexts.invalidEmail }));

interface CreatedInvitation {
  readonly id: string;
  readonly email: string;
  readonly expiresAt: string;
  readonly link: string;
}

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
      setError(parsed.error.issues[0]?.message ?? teamInviteTexts.invalidEmail);
      return;
    }
    inFlight.current = true;
    setPending(true);
    setError(undefined);
    try {
      const answer = await apiFetch<CreatedInvitation>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations`, {
        method: 'POST',
        headers: { 'Idempotency-Key': intent.key },
        body: JSON.stringify({ email: parsed.data }),
      });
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
        setError(teamInviteTexts.notInvited);
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function copy(link: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      toast.success(teamInviteTexts.copied);
    } catch {
      toast.error(teamInviteTexts.notCopied);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <form className="flex flex-wrap items-start gap-2" noValidate onSubmit={(e) => void submit(e)}>
        <div className="min-w-0 flex-1 basis-64">
          <FormField name="invite-email" label={teamInviteTexts.email} error={error}>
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
          {teamInviteTexts.invite}
        </Button>
      </form>
      {created !== null && (
        <Alert variant="success" role="status">
          <AlertTitle className="col-start-1">{teamInviteTexts.linkFor(created.email)}</AlertTitle>
          <AlertDescription className="col-start-1 w-full justify-items-stretch gap-3">
            <p>{teamInviteTexts.sendYourself}</p>
            <Input readOnly value={created.link} aria-label={teamInviteTexts.link} onFocus={(e) => e.target.select()} />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="button" variant="inverse" onClick={() => void copy(created.link)}>
                {teamInviteTexts.copyLink}
              </Button>
              <span className="text-sm">{teamInviteTexts.validUntil(formatDateSofia(created.expiresAt))}</span>
            </div>
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
