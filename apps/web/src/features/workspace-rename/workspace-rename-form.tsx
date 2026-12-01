import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { type Workspace, workspaceKeys } from '../../entities/workspace';
import { ApiError, apiFetch } from '../../shared/api';
import { FormField, type VersionConflict, VersionConflictDialog, versionConflictOf } from '../../shared/components';
import { formatTimeSofia } from '../../shared/date';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { toast } from '../../shared/ui/sonner';
import { workspaceRenameTexts } from './texts';

// INV-80, the table: "Име на кантората" is required and up to 200 characters (the api checks the same).
const nameSchema = z
  .string()
  .trim()
  .min(1, { error: workspaceRenameTexts.required })
  .max(200, { error: workspaceRenameTexts.max200 });

// The workspace in details.current of a 409 VERSION_CONFLICT.
function currentOf(conflict: VersionConflict): Workspace | null {
  const { id, name } = conflict.current;
  if (typeof id !== 'string' || typeof name !== 'string') return null;
  return { id, name, version: conflict.version, updatedAt: conflict.updatedAt, updatedBy: conflict.updatedBy };
}

interface WorkspaceRenameFormProps {
  readonly workspace: Workspace;
}

// The name of the workspace with "Запиши" (К10). The version is the one the user opened the form with (ADR-002 §8): a
// change made meanwhile in another tab gives 409 and the dialog of ADR-001 §11 (К12); nothing is written over it
// without the user's choice.
export function WorkspaceRenameForm({ workspace }: WorkspaceRenameFormProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(workspace.name);
  const [version, setVersion] = useState(workspace.version);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<Workspace | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  function show(next: Workspace): void {
    queryClient.setQueryData(workspaceKeys.workspace(next.id), next);
    void queryClient.invalidateQueries({ queryKey: workspaceKeys.me });
  }

  async function save(baseVersion: number): Promise<void> {
    const parsed = nameSchema.safeParse(name);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? workspaceRenameTexts.required);
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFieldError(undefined);
    setFormError(null);
    try {
      const saved = await apiFetch<Workspace>(`/api/v1/workspaces/${encodeURIComponent(workspace.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ name: parsed.data, version: baseVersion }),
      });
      setConflict(null);
      setName(saved.name);
      setVersion(saved.version);
      show(saved);
      // INV-217 К4: the toast „Записано“ at the bottom; the user stays on „Кантора“.
      toast(workspaceRenameTexts.saved);
    } catch (error) {
      const theirs = versionConflictOf(error);
      const current = theirs === null ? null : currentOf(theirs);
      if (current !== null) {
        setConflict(current);
        show(current);
      } else if (error instanceof ApiError && error.fields.length > 0) {
        setFieldError(error.fields.find((f) => f.path === 'name')?.message ?? error.message);
      } else {
        setFormError(error instanceof Error ? error.message : workspaceRenameTexts.saveFailed);
      }
    } finally {
      inFlight.current = false;
      setPending(false);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void save(version);
  }

  function keepMine(): void {
    if (conflict === null) return;
    setVersion(conflict.version);
    void save(conflict.version);
  }

  function dropMine(): void {
    if (conflict === null) return;
    setName(conflict.name);
    setVersion(conflict.version);
    setConflict(null);
  }

  return (
    <form className="flex max-w-md flex-col gap-4" noValidate onSubmit={onSubmit}>
      <FormField name="name" label={workspaceRenameTexts.name} error={fieldError}>
        <Input type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </FormField>
      <VersionConflictDialog
        open={conflict !== null}
        title={workspaceRenameTexts.conflictTitle}
        description={
          conflict === null ? '' : workspaceRenameTexts.conflict(conflict.updatedBy.fullName, formatTimeSofia(conflict.updatedAt))
        }
        pending={pending}
        onKeepMine={keepMine}
        onDropMine={dropMine}
      >
        {conflict !== null && <p className="text-sm">{workspaceRenameTexts.conflictNames(conflict.name, name)}</p>}
      </VersionConflictDialog>
      {formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {workspaceRenameTexts.save}
        </Button>
      </div>
    </form>
  );
}
