import type { ReactNode } from 'react';
import { Button } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { conflictTexts } from './texts';

export interface VersionConflictDialogProps {
  readonly open: boolean;
  readonly title: string;
  /** Who changed the record and when, ending with "Твоите промени не са записани." */
  readonly description: string;
  /** What differs: the value now and the user's own. */
  readonly children?: ReactNode;
  readonly pending: boolean;
  readonly onKeepMine: () => void;
  /** Also runs when the dialog is closed with Esc: nothing is written over the other change without a choice. */
  readonly onDropMine: () => void;
}

// The window of a conflict of versions (ADR-001 §11): a colleague, or the user in another tab, saved the record first.
// The user chooses: his changes on the new version, or the new version as it is.
export function VersionConflictDialog({ open, title, description, children, pending, onKeepMine, onDropMine }: VersionConflictDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onDropMine())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
        <DialogFooter>
          <Button type="button" onClick={onKeepMine} disabled={pending}>
            {conflictTexts.keepMine}
          </Button>
          <Button type="button" variant="outline" onClick={onDropMine} disabled={pending}>
            {conflictTexts.dropMine}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
