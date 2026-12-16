import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import type { Workspace } from '../../services/workspaces';
import { workspaceKeys } from '../../services/workspaces';
import { ApiError } from '../../helpers/api-error';
import { renameWorkspace } from '../../services/generated';
import { FormField } from '../../components/form-field';
import type { VersionConflict } from '../../components/version-conflict';
import { VersionConflictDialog } from '../../components/version-conflict-dialog';
import { versionConflictOf } from '../../components/version-conflict';
import { formatTimeSofia } from '../../helpers/date';
import { Button } from '../../components/button';
import { Input } from '../../components/input';
import { toast } from '../../components/toast';
import { t } from '../../i18n/t';

// The name of the workspace is required and up to 200 characters (the api checks the same).
const nameSchema = z
  .string()
  .trim()
  .min(1, { error: t('workspaceRename.required') })
  .max(200, { error: t('workspaceRename.max200') });

// The workspace in details.current of a 409 VERSION_CONFLICT, with who changed it (a conflict always says it).
type CurrentWorkspace = Workspace & Required<Pick<Workspace, 'updatedBy'>>;

function currentOf(conflict: VersionConflict): CurrentWorkspace | null {
  const { id, name } = conflict.current;
  if (typeof id !== 'string' || typeof name !== 'string') return null;
  return { id, name, version: conflict.version, updatedAt: conflict.updatedAt, updatedBy: conflict.updatedBy };
}

interface WorkspaceRenameFormProps {
  readonly workspace: Workspace;
}

// The name of the workspace with "Запиши". The version is the one the user opened the form with: a
// change made meanwhile in another tab gives 409 and the dialog of the version conflict; nothing is written over it
// without the user's choice.
export function WorkspaceRenameForm({ workspace }: WorkspaceRenameFormProps) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(workspace.name);
  const [version, setVersion] = useState(workspace.version);
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<CurrentWorkspace | null>(null);
  const [pending, setPending] = useState(false);
  const inFlight = useRef(false);

  function show(next: Workspace): void {
    queryClient.setQueryData(workspaceKeys.workspace(next.id), next);
    void queryClient.invalidateQueries({ queryKey: workspaceKeys.me });
  }

  async function save(baseVersion: number): Promise<void> {
    const parsed = nameSchema.safeParse(name);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? t('workspaceRename.required'));
      return;
    }
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setFieldError(undefined);
    setFormError(null);
    try {
      const saved = await renameWorkspace(workspace.id, { name: parsed.data, version: baseVersion });
      setConflict(null);
      setName(saved.name);
      setVersion(saved.version);
      show(saved);
      // The toast „Записано“ at the bottom; the user stays on „Пространството“.
      toast(t('workspaceRename.saved'));
    } catch (error) {
      const theirs = versionConflictOf(error);
      const current = theirs === null ? null : currentOf(theirs);
      if (current !== null) {
        setConflict(current);
        show(current);
      } else if (error instanceof ApiError && error.fields.length > 0) {
        setFieldError(error.fields.find((f) => f.path === 'name')?.message ?? error.message);
      } else {
        setFormError(error instanceof Error ? error.message : t('workspaceRename.saveFailed'));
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
      <FormField name="name" label={t('workspaceRename.name')} error={fieldError}>
        <Input type="text" value={name} onChange={(e) => setName(e.target.value)} />
      </FormField>
      <VersionConflictDialog
        open={conflict !== null}
        title={t('workspaceRename.conflictTitle')}
        description={
          conflict === null ? '' : t('workspaceRename.conflict', { who: conflict.updatedBy.fullName, time: formatTimeSofia(conflict.updatedAt) })
        }
        pending={pending}
        onKeepMine={keepMine}
        onDropMine={dropMine}
      >
        {conflict !== null && <p className="text-sm">{t('workspaceRename.conflictNames', { theirs: conflict.name, mine: name })}</p>}
      </VersionConflictDialog>
      {formError !== null && (
        <p role="alert" className="text-sm text-destructive">
          {formError}
        </p>
      )}
      <div>
        <Button type="submit" disabled={pending} aria-busy={pending}>
          {t('workspaceRename.save')}
        </Button>
      </div>
    </form>
  );
}
