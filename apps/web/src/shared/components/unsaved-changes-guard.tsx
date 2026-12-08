import { useBlocker } from '@tanstack/react-router';
import { ConfirmDialog } from './confirm-dialog';
import { t } from '../../i18n/t';

interface UnsavedChangesGuardProps {
  /** The form has changes that are not saved. */
  readonly dirty: boolean;
}

// ADR-001 §3 (INV-90 К6): while a form has changes not saved, leaving its page (another firm from the switcher, a link,
// Back) first asks „Имаш незаписани промени. Да ги откажа ли?“. „Остани“ is the default (the first button, which takes
// the focus; Esc does the same) and keeps the page with the changes; „Откажи промените“ goes on without them. A change
// of the search part of the same address does not leave the page and does not ask. The question is the app's own:
// the browser's „Leave site?“ on a reload or a closed tab is off (the router turns it on by default, and then it would
// ask on every reload of the page, with changes or without).
export function UnsavedChangesGuard({ dirty }: UnsavedChangesGuardProps) {
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) => dirty && current.pathname !== next.pathname,
    enableBeforeUnload: false,
    withResolver: true,
  });

  return (
    <ConfirmDialog
      open={blocker.status === 'blocked'}
      onOpenChange={(open) => {
        if (!open) blocker.reset?.();
      }}
      title={t('unsavedChanges.question')}
      actionLabel={t('unsavedChanges.discard')}
      cancelLabel={t('unsavedChanges.stay')}
      onConfirm={() => blocker.proceed?.()}
    />
  );
}
