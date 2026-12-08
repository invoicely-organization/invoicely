import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { taskKeys, useCompanyState } from '../../services/tasks';
import { ApiError } from '../../helpers/api-error';
import { jobPollInterval } from '../../services/job-polling';
import { useIntent } from '../../services/use-intent';
import { getGetJobQueryKey, useGetJob, useRefreshCompany } from '../../services/generated';
import { toast } from '../../components/sonner';
import { t } from '../../i18n/t';

// Why the last refresh did not pass: the code and the message of the failed job, or of the refused request.
export interface RefreshFailure {
  readonly code: string;
  readonly message: string;
}

export interface CompanyRefresh {
  // The time of the last check, from GET /state; null before the first one.
  readonly refreshedAt: string | null;
  // A refresh of the company is queued or running: the own one, or one the api runs on its own (К12).
  readonly running: boolean;
  readonly failure: RefreshFailure | null;
  readonly start: () => void;
}

// „Провери сега“ (INV-86; ADR-001 §11; ADR-002 §9): POST /refresh with the Idempotency-Key of the intent, 202 with the
// jobId, then GET /jobs/{jobId} by the polling of ADR-001 §11 until it is done. While a refresh of the company is queued
// or running the button is not active (К12). A succeeded job brings the toast „Проверката мина“ and the deadlines, the
// tasks and the time read again on the same screen (К25); a failed one keeps the old time and says why, and „Опитай
// пак“ is a new intent with a new key (К13). A refresh the api ran on its own (a new company, a change, the night)
// shows too: when the time of the state changes, the lists are read again (К6, К10).
export function useCompanyRefresh(companyId: string): CompanyRefresh {
  const queryClient = useQueryClient();
  const state = useCompanyState(companyId);
  const intent = useIntent();
  const refresh = useRefreshCompany();
  const [jobId, setJobId] = useState<string | null>(null);
  const [failure, setFailure] = useState<RefreshFailure | null>(null);
  const job = useGetJob(companyId, jobId ?? '', {
    query: {
      enabled: jobId !== null,
      retry: false,
      refetchInterval: (query) => jobPollInterval(query.state.data?.status, query.state.dataUpdateCount),
    },
  });

  const refreshedAt = state.data?.refreshedAt ?? null;
  const loaded = state.data !== undefined;
  // The time last seen; undefined until the state is first read, so the first read reads nothing again.
  const seenAt = useRef<string | null | undefined>(undefined);
  useEffect(() => {
    if (!loaded) return;
    if (seenAt.current !== undefined && refreshedAt !== seenAt.current) {
      void queryClient.invalidateQueries({ queryKey: taskKeys.deadlines(companyId) });
      void queryClient.invalidateQueries({ queryKey: taskKeys.tasks(companyId) });
    }
    seenAt.current = refreshedAt;
  }, [companyId, loaded, queryClient, refreshedAt]);

  const { complete } = intent;
  const status = job.data?.jobId === jobId ? job.data?.status : undefined;
  const jobError = job.data?.error ?? null;
  useEffect(() => {
    if (jobId === null || (status !== 'succeeded' && status !== 'failed')) return;
    setJobId(null);
    complete();
    // The new time reads the deadlines and the tasks again (the effect above); a failed job keeps the old one.
    void queryClient.invalidateQueries({ queryKey: taskKeys.state(companyId) });
    if (status === 'failed') setFailure({ code: jobError?.code ?? '', message: jobError?.message ?? t('companyRefresh.failed') });
    else toast(t('companyRefresh.checked'));
  }, [companyId, complete, jobError, jobId, queryClient, status]);

  function start(): void {
    setFailure(null);
    refresh.mutate(
      { companyId, headers: { 'Idempotency-Key': intent.key } },
      {
        onSuccess: ({ jobId: id }) => {
          // The api answers the jobId of a refresh that is already running (К12): its old answer is not the new one.
          queryClient.removeQueries({ queryKey: getGetJobQueryKey(companyId, id) });
          setJobId(id);
        },
        onError: (error) => {
          setFailure({ code: error instanceof ApiError ? error.code : '', message: error.message });
        },
      },
    );
  }

  return {
    refreshedAt,
    running: refresh.isPending || jobId !== null || (state.data?.refreshJobId ?? null) !== null,
    failure,
    start,
  };
}
