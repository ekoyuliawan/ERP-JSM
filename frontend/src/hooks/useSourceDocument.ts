import {
  keepPreviousData,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';

import type { FieldError, JournalPreview } from '../lib/api/client';
import { ServerValidationError, VersionConflictError } from '../lib/api/errors';
import type {
  DocumentReturn,
  DocumentVersion,
  DocumentVoid,
  Transition,
  WaitingQueue,
} from '../lib/api/sourceDocumentApi';
import { invalidateEntity, invalidateLedger, queryKeys } from '../lib/queryKeys';
import type { SourceDocumentAdapter } from '../lib/sourceDocuments';

// One page of a document's list. The previous page stays on screen while the next one loads, so
// the table does not flash. A search the server would reject (an inverted date range) is not
// sent at all. `lastList` is what the list last answered in this session, for its tabs while it
// loads: kept until `queryClient.clear` ends the session.
export function useDocumentList<Search, Page>(
  document: SourceDocumentAdapter<unknown>,
  search: Search,
  fetchList: (search: Search) => Promise<Page>,
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  const remembered = queryKeys[document.entity].lastList;
  const lastList = useQuery<Page>({
    queryKey: queryKeys[document.entity].lastList,
    queryFn: skipToken,
    gcTime: Infinity,
  }).data;
  const query = useQuery({
    queryKey: queryKeys[document.entity].list(search),
    queryFn: async () => {
      const page = await fetchList(search);
      queryClient.setQueryData(remembered, page);
      return page;
    },
    enabled,
    placeholderData: keepPreviousData,
    retry: false,
  });
  return { query, lastList };
}

// The choices a document's form offers: Akun, Pelanggan, and the like, cached under its entity so
// saving one of those masters reloads them (lib/queryKeys).
export function useDocumentFormOptions<Options>(
  document: SourceDocumentAdapter<unknown>,
  fetchOptions: () => Promise<Options>,
) {
  return useQuery({
    queryKey: queryKeys[document.entity].formOptions,
    queryFn: fetchOptions,
    retry: false,
  });
}

/** With `enabled` false it loads only when asked to, for a part of a page that shows the document. */
export function useSourceDocument<Document>(
  document: SourceDocumentAdapter<Document>,
  id: string,
  { enabled = true } = {},
) {
  return useQuery({
    queryKey: queryKeys[document.entity].detail(id),
    queryFn: () => document.api.get(id),
    enabled,
    retry: false,
  });
}

/** What the server says Posting would do; only a load that failed is an error of the query. */
export type JournalPreviewAnswer =
  | { journal: JournalPreview }
  | { refused: readonly FieldError[] }
  /** The document on screen is no longer the one the server holds. */
  | { changed: true };

async function previewAnswer(
  document: SourceDocumentAdapter<unknown>,
  id: string,
): Promise<JournalPreviewAnswer> {
  try {
    return { journal: await document.api.journalPreview(id) };
  } catch (error) {
    if (error instanceof ServerValidationError) {
      return { refused: error.fields };
    }
    if (error instanceof VersionConflictError) {
      return { changed: true };
    }
    throw error;
  }
}

// Asked again on every visit: a mapping, an Account or a period may have changed since.
export function useJournalPreview(
  document: SourceDocumentAdapter<unknown>,
  { id, version }: DocumentVersion,
  { enabled = true } = {},
) {
  return useQuery({
    queryKey: queryKeys[document.entity].preview(id, version),
    queryFn: () => previewAnswer(document, id),
    enabled,
    staleTime: 0,
    retry: false,
  });
}

export const queueQuery = (document: SourceDocumentAdapter<unknown>, queue: WaitingQueue) => ({
  queryKey: queryKeys[document.entity].queue(queue),
  queryFn: () => document.api.queue(queue),
  retry: false as const,
});

/** The queue asked for, or nothing while there is none. */
export function useWaitingQueue(
  document: SourceDocumentAdapter<unknown>,
  queue: WaitingQueue | undefined,
) {
  return useQuery({
    ...queueQuery(document, queue ?? 'SUBMITTED'),
    enabled: queue !== undefined,
  });
}

// A save or status change answers with the document as it now is, so its detail is written in
// place rather than reloaded; reloading first would show a page that no longer fits it (such as
// its edit form) before the caller moves on. Its lists reload. A failed change reloads
// everything, so a version conflict shows the newer data. Posting and voiding also move the
// ledger.
export function useDocumentChange<Document extends { id: string }, Variables>(
  document: SourceDocumentAdapter<Document>,
  change: (variables: Variables) => Promise<Document>,
  { movesLedger = false } = {},
) {
  const queryClient = useQueryClient();
  const keys = queryKeys[document.entity];
  return useMutation({
    mutationFn: change,
    onSuccess: (saved) => {
      queryClient.setQueryData(keys.detail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: keys.lists });
      if (movesLedger) {
        void invalidateLedger(queryClient);
        for (const entity of document.settles ?? []) {
          void queryClient.invalidateQueries({ queryKey: queryKeys[entity].all });
        }
      }
    },
    onError: (error) => {
      const reloaded = invalidateEntity(queryClient, document.entity);
      // A refused Posting can mean that what this User may post has changed since /me was read.
      if (movesLedger) {
        void queryClient.invalidateQueries({ queryKey: queryKeys.me.all });
      }
      // Of a conflict the failure waits for the reload, so that it is said once, of what is then
      // on screen.
      return error instanceof VersionConflictError ? reloaded : undefined;
    },
  });
}

export function useDocumentTransition<Document extends { id: string }>(
  document: SourceDocumentAdapter<Document>,
  transition: Transition,
) {
  return useDocumentChange(
    document,
    (current: DocumentVersion) => document.api.transition(transition, current),
    { movesLedger: transition === 'post' },
  );
}

export function useReturnDocument<Document extends { id: string }>(
  document: SourceDocumentAdapter<Document>,
) {
  return useDocumentChange(document, (change: DocumentReturn) =>
    document.api.returnToDraft(change),
  );
}

export function useVoidDocument<Document extends { id: string }>(
  document: SourceDocumentAdapter<Document>,
) {
  return useDocumentChange(document, (change: DocumentVoid) => document.api.void(change), {
    movesLedger: true,
  });
}

// After a delete the document is gone: its detail is dropped rather than reloaded (which would
// only answer 404 while the page navigates away), and the lists reload. A failed delete
// reloads everything, so a version conflict shows the newer data.
export function useDeleteDocument<Document>(document: SourceDocumentAdapter<Document>) {
  const queryClient = useQueryClient();
  const keys = queryKeys[document.entity];
  return useMutation({
    mutationFn: (current: DocumentVersion) => document.api.remove(current),
    onSuccess: (_, { id }) => {
      queryClient.removeQueries({ queryKey: keys.detail(id) });
      void queryClient.invalidateQueries({ queryKey: keys.lists });
    },
    onError: () => {
      void invalidateEntity(queryClient, document.entity);
    },
  });
}
