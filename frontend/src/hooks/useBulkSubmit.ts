import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { useState } from 'react';

import { UnauthenticatedError } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { invalidateEntity, queryKeys } from '../lib/queryKeys';
import type { SourceDocumentAdapter } from '../lib/sourceDocuments';

/** A Draf to submit, known by the code its row shows. */
export interface ChosenDraft {
  id: string;
  code: string;
}

export interface BulkSubmitResult {
  /** How many were to be submitted. */
  of: number;
  failures: (ChosenDraft & { error: unknown })[];
}

/**
 * Submits the chosen Draf one after another, each in its own request and so its own transaction;
 * one that is refused stays a Draf and the rest go on.
 */
export function useBulkSubmit(document: SourceDocumentAdapter<{ version: number }>) {
  const queryClient = useQueryClient();
  // Which of them is being submitted, counted from 1.
  const [at, setAt] = useState(0);
  const submit = useMutation({
    mutationFn: async (drafts: readonly ChosenDraft[]): Promise<BulkSubmitResult> => {
      const failures: BulkSubmitResult['failures'] = [];
      for (const [index, draft] of drafts.entries()) {
        setAt(index + 1);
        try {
          // A row of a list carries no version.
          const { version } = await document.api.get(draft.id);
          await document.api.transition('submit', { id: draft.id, version });
        } catch (error) {
          // A lost Session is no document's failure: the User is on the way to /login.
          if (error instanceof UnauthenticatedError) {
            throw error;
          }
          // The mutation itself succeeds, so what a refusal means for the menus is said here.
          if (error instanceof PermissionDeniedError) {
            void queryClient.invalidateQueries({ queryKey: queryKeys.me.all });
          }
          failures.push({ ...draft, error });
        }
      }
      return { of: drafts.length, failures };
    },
    onSettled: () => invalidateEntity(queryClient, document.entity),
  });
  // Leaving the list would lose what failed, and closing the tab would stop half way. A filter or
  // a page is the same list, and a lost Session goes to /login whatever runs.
  useBlocker({
    shouldBlockFn: ({ current, next }) =>
      submit.isPending && next.pathname !== current.pathname && next.pathname !== '/login',
    enableBeforeUnload: () => submit.isPending,
  });
  return { submit, at };
}
