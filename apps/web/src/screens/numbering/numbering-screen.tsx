import { Link } from '@tanstack/react-router';
import { CircleAlertIcon } from 'lucide-react';
import { useSequences } from '../../entities/sequence';
import { ApiError } from '../../shared/api';
import { PageState } from '../../shared/components';
import { Alert, AlertDescription } from '../../shared/ui/alert';
import { numberingScreenTexts } from './texts';
import { SequenceRow } from './sequence-row';

interface NumberingScreenProps {
  readonly companyId: string;
}

// The screen "Номерация" (INV-161) at /c/$companyId/numbering: the sequences of the company, each with its start number
// set once (ADR-009 §4), under the explanation of where the numbering goes on from. The states of ADR-001 §13; 403 is
// "Нямаш достъп до тази фирма" with a link to the dashboard (ADR-001 §11).
export function NumberingScreen({ companyId }: NumberingScreenProps) {
  const sequences = useSequences(companyId);

  let body;
  if (sequences.error instanceof ApiError && sequences.error.status === 403) {
    body = (
      <Alert variant="destructive">
        <CircleAlertIcon aria-hidden="true" />
        <AlertDescription>
          <p>{numberingScreenTexts.forbidden}</p>
          <Link to="/" className="font-medium underline underline-offset-4 hover:no-underline">
            {numberingScreenTexts.toDashboard}
          </Link>
        </AlertDescription>
      </Alert>
    );
  } else if (sequences.isError) {
    body = (
      <PageState kind="error" title={numberingScreenTexts.loadError} onRetry={() => void sequences.refetch()} />
    );
  } else if (sequences.data === undefined) {
    body = <PageState kind="loading" />;
  } else if (sequences.data.items.length === 0) {
    body = <PageState kind="empty" title={numberingScreenTexts.empty} />;
  } else {
    body = (
      <div className="flex flex-col gap-4">
        {sequences.data.items.map((sequence) => (
          <SequenceRow key={sequence.kind} companyId={companyId} sequence={sequence} />
        ))}
      </div>
    );
  }

  return (
    <section className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{numberingScreenTexts.title}</h1>
        <p className="text-muted-foreground">{numberingScreenTexts.explanation}</p>
      </div>
      {body}
    </section>
  );
}
