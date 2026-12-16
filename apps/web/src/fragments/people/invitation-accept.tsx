import { useEffect, useRef, useState } from 'react';
import { CircleAlertIcon } from 'lucide-react';
import { ApiError } from '../../helpers/api-error';
import { useIntent } from '../../services/use-intent';
import { acceptInvitation } from '../../services/generated';
import { Alert, AlertDescription } from '../../components/alert';
import { t } from '../../i18n/t';

interface InvitationAcceptProps {
  readonly token: string;
  /** The workspace the user joined. */
  readonly onAccepted: (workspaceId: string) => void;
  /** The api refused the invitation (used, expired, cancelled, for another email, ...); its text is shown here. */
  readonly onRefused?: () => void;
}

type State = { kind: 'accepting' } | { kind: 'failed'; message: string };

// The acceptance of an invitation by the logged-in user: POST /invitations/{token}/accept once
// when the page opens. A refusal shows the message of the api as it is ("Поканата вече е използвана", "Поканата е за
// друг имейл", ...); nothing changes then.
export function InvitationAccept({ token, onAccepted, onRefused }: InvitationAcceptProps) {
  const [state, setState] = useState<State>({ kind: 'accepting' });
  const intent = useIntent({ token });
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // The token comes from the address as it was typed, so it is encoded for the path.
    acceptInvitation(encodeURIComponent(token), { 'Idempotency-Key': intent.key }).then(
      (accepted) => onAccepted(accepted.workspaceId),
      (error: unknown) => {
        setState({
          kind: 'failed',
          message: error instanceof ApiError ? error.message : t('invitationAccept.notAccepted'),
        });
        onRefused?.();
      },
    );
  }, [token, intent.key, onAccepted, onRefused]);

  if (state.kind === 'accepting') {
    return (
      <p role="status" className="text-muted-foreground">
        {t('invitationAccept.accepting')}
      </p>
    );
  }
  return (
    <Alert variant="destructive">
      <CircleAlertIcon aria-hidden="true" />
      <AlertDescription>
        <p>{state.message}</p>
      </AlertDescription>
    </Alert>
  );
}
