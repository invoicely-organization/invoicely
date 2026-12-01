import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { teamKeys } from '../../entities/team';
import { ApiError, apiFetch, useIntent } from '../../shared/api';
import { FormField } from '../../shared/components';
import { formatDateSofia } from '../../shared/date';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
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
// invites). The answer is the link with "Копирай линка" and "Важи до"; in M1 the one who invites sends it himself. A
// double click sends one request, with one Idempotency-Key (ADR-001 §11).
export function TeamInviteForm({ workspaceId }: TeamInviteFormProps) {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreatedInvitation | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);
  const intent = useIntent({ workspaceId, email: email.trim() });

  if (!open) {
    return (
      <div>
        <Button type="button" onClick={() => setOpen(true)}>
          {teamInviteTexts.invite}
        </Button>
      </div>
    );
  }

  async function submit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (inFlight.current) return;
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? teamInviteTexts.invalidEmail);
      return;
    }
    inFlight.current = true;
    setPending(true);
    setFieldError(undefined);
    setFormError(null);
    try {
      const answer = await apiFetch<CreatedInvitation>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations`, {
        method: 'POST',
        headers: { 'Idempotency-Key': intent.key },
        body: JSON.stringify({ email: parsed.data }),
      });
      setCreated(answer);
      setCopied(false);
      intent.complete();
      void queryClient.invalidateQueries({ queryKey: teamKeys.invitations(workspaceId) });
    } catch (error) {
      if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
        setFieldError(error.fields.find((f) => f.path === 'email')?.message ?? error.message);
      } else if (error instanceof ApiError && error.code === 'ALREADY_MEMBER') {
        setFieldError(error.message);
      } else {
        setFormError(error instanceof Error ? error.message : String(error));
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  async function copy(link: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <form className="flex flex-col gap-4" noValidate onSubmit={(e) => void submit(e)}>
      <FormField name="invite-email" label={teamInviteTexts.email} error={fieldError}>
        <Input type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} />
      </FormField>
      {formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {teamInviteTexts.invite}
        </Button>
      </div>
      {created !== null && (
        <div className="flex flex-col gap-2 rounded-lg border p-4" role="status">
          <Input readOnly value={created.link} aria-label={teamInviteTexts.link} onFocus={(e) => e.target.select()} />
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" onClick={() => void copy(created.link)}>
              {teamInviteTexts.copyLink}
            </Button>
            <span className="text-sm">{teamInviteTexts.validUntil(formatDateSofia(created.expiresAt))}</span>
            {copied && <span className="text-sm text-muted-foreground">{teamInviteTexts.copied}</span>}
          </div>
          <p className="text-sm text-muted-foreground">{teamInviteTexts.sendYourself}</p>
        </div>
      )}
    </form>
  );
}
