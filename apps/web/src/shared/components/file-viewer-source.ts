import { useEffect, useState } from 'react';

// INV-105: FileViewer gets the file by a signed address that lives 5 minutes (ADR-013 "Затворен Supabase" т. 7), so the
// screen gives a function for a fresh address, not an address. The file is read once into a Blob: the same bytes are
// shown and downloaded under the name from props (a cross-origin address ignores the name of a download).

/** The file FileViewer shows. Keep `getUrl` stable (useCallback): a new function is a new file. */
export interface FileViewerFile {
  /** The name of the download, e.g. faktura-telekom.pdf. */
  readonly name: string;
  /** application/pdf, image/jpeg or image/png. */
  readonly mimeType: string;
  /** Gives a fresh signed address of the file. */
  readonly getUrl: () => Promise<string>;
}

export type FileSource = { readonly status: 'loading' } | { readonly status: 'ready'; readonly blob: Blob } | { readonly status: 'error' };

async function readOnce(getUrl: () => Promise<string>, signal: AbortSignal): Promise<Blob> {
  const url = await getUrl();
  // The only allowed network exception in apps/web outside shared/api: the bytes of a file by a signed address of
  // Storage (ADR-013 т. 7), not our API, so Orval does not apply; do not rewrite it through shared/api. When ESLint gets
  // the rule "network only through shared/api", exclude this file by name.
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`The address of the file answered ${String(response.status)}`);
  return response.blob();
}

/**
 * Reads the file. When the address fails (403: it has expired), asks `getUrl()` once more by itself (ADR-001 §9); when
 * that fails too, the source is an error and only `retry` (the button „Опитай пак“) tries again.
 */
export function useFileSource(getUrl: (() => Promise<string>) | null): { readonly source: FileSource; readonly retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [source, setSource] = useState<FileSource>({ status: 'loading' });

  useEffect(() => {
    if (getUrl === null) return;
    const controller = new AbortController();
    setSource({ status: 'loading' });
    const read = async (): Promise<Blob> => {
      try {
        return await readOnce(getUrl, controller.signal);
      } catch (first) {
        if (controller.signal.aborted) throw first;
        return readOnce(getUrl, controller.signal);
      }
    };
    read().then(
      (blob) => {
        if (!controller.signal.aborted) setSource({ status: 'ready', blob });
      },
      () => {
        if (!controller.signal.aborted) setSource({ status: 'error' });
      },
    );
    return () => controller.abort();
  }, [getUrl, attempt]);

  return { source, retry: () => setAttempt((n) => n + 1) };
}
