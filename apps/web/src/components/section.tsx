import { useId, type ReactNode } from 'react';
import { PageState } from './page-state';
import { cn } from './utils';

// ADR-001 "2. Папки", правило 2, and "13. Четирите състояния на екрана": the one frame of a section. The title, the
// place of an action on its right, and under them one of the four states: the first loading (a skeleton, only after
// 200 ms), empty, error, or the data, which are the children. A fragment gives it the texts and the data and never
// draws a frame of its own. With data already in the cache the fragment gives `data`: a refresh shows no skeleton.
export type SectionState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'empty'; readonly text: string }
  | { readonly kind: 'error'; readonly text: string; readonly requestId?: string; readonly onRetry: () => void }
  | { readonly kind: 'data' };

export interface SectionProps {
  readonly title: string;
  readonly state: SectionState;
  /** The action of the section, on the right of the title: it stays in every state. */
  readonly action?: ReactNode;
  /** The anchor of the section in the address (#bank-accounts). */
  readonly id?: string;
  readonly className?: string;
  readonly children?: ReactNode;
}

export function Section({ title, state, action, id, className, children }: SectionProps) {
  const headingId = useId();
  return (
    <section id={id} aria-labelledby={headingId} className={cn('flex scroll-mt-6 flex-col gap-3', className)}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={headingId} className="font-display text-xl font-bold leading-tight">
          {title}
        </h2>
        {action}
      </div>
      {state.kind === 'loading' && <PageState kind="loading" />}
      {state.kind === 'empty' && <PageState kind="empty" title={state.text} />}
      {state.kind === 'error' && (
        <PageState kind="error" title={state.text} onRetry={state.onRetry} {...(state.requestId === undefined ? {} : { requestId: state.requestId })} />
      )}
      {state.kind === 'data' && children}
    </section>
  );
}
