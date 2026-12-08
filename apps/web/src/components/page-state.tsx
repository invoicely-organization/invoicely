import type { ReactNode } from 'react';
import { CircleAlertIcon } from 'lucide-react';
import { Button } from './button';
import { Card, CardContent } from './card';
import { Skeleton } from './skeleton';
import { useSlow } from './use-slow';
import { t } from '../i18n/t';

// ADR-001 "13. Четирите състояния на екрана": loading (a skeleton, only after 200 ms), empty and error, each in a card;
// the data is the screen.
// The empty state is the one of the prototype: a muted line of text in the card (what this is and how it fills up),
// with no icon.
export type PageStateProps =
  | { readonly kind: 'loading' }
  | { readonly kind: 'empty'; readonly title: string; readonly description?: string; readonly action?: ReactNode }
  | { readonly kind: 'error'; readonly title: string; readonly requestId?: string; readonly onRetry: () => void };

// The skeleton of the first loading: nothing for the first 200 ms (useSlow), then the grey blocks.
function Loading() {
  const slow = useSlow(true);
  if (!slow) return null;
  return (
    <Card role="status" aria-busy="true" aria-label={t('sharedComponents.loading')}>
      <CardContent className="flex flex-col gap-3">
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-4 w-2/3" />
        <Skeleton className="h-4 w-1/2" />
      </CardContent>
    </Card>
  );
}

export function PageState(props: PageStateProps) {
  if (props.kind === 'loading') return <Loading />;

  if (props.kind === 'error') {
    return (
      <Card role="alert">
        <CardContent className="flex flex-col items-start gap-3">
          <CircleAlertIcon className="size-6 text-destructive" aria-hidden="true" />
          <p className="font-semibold">{props.title}</p>
          {props.requestId !== undefined && (
            <p className="text-sm text-muted-foreground">{t('sharedComponents.requestId', { id: props.requestId })}</p>
          )}
          <Button variant="outline" onClick={props.onRetry}>
            {t('sharedComponents.retry')}
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="flex flex-col items-start gap-3">
        <p className="text-muted-foreground">{props.title}</p>
        {props.description !== undefined && <p className="text-sm text-muted-foreground">{props.description}</p>}
        {props.action}
      </CardContent>
    </Card>
  );
}
