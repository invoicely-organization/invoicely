import { useEffect, useRef, useState } from 'react';
import { apiFetch, useIntent } from '../../shared/api';
import { invitationAcceptTexts } from './texts';

interface InvitationAcceptProps {
  readonly token: string;
  readonly onAccepted: () => void;
}

type State = { kind: 'accepting' } | { kind: 'failed'; message: string };

// The acceptance of an invitation by the logged-in user (INV-85 К4, К7 to К11): POST /invitations/{token}/accept once
// when the page opens. A refusal shows the message of the api as it is ("Поканата вече е използвана", "Поканата е за
// друг имейл", ...); nothing changes then.
export function InvitationAccept({ token, onAccepted }: InvitationAcceptProps) {
  const [state, setState] = useState<State>({ kind: 'accepting' });
  const intent = useIntent({ token });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    apiFetch<unknown>(`/api/v1/invitations/${encodeURIComponent(token)}/accept`, {
      method: 'POST',
      headers: { 'Idempotency-Key': intent.key },
    }).then(
      () => onAccepted(),
      (error: unknown) => setState({ kind: 'failed', message: error instanceof Error ? error.message : String(error) }),
    );
  }, [token, intent.key, onAccepted]);

  if (state.kind === 'accepting') {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {invitationAcceptTexts.accepting}
      </p>
    );
  }
  return (
    <p role="alert" className="text-sm text-destructive">
      {state.message}
    </p>
  );
}
