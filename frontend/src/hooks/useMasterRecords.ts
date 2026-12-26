import { useMutation, useQueryClient } from '@tanstack/react-query';

import { PermissionDeniedError } from '../lib/api/errors';
import { type Entity, invalidateEntity } from '../lib/queryKeys';

/** A master record as of the version the User last saw. */
export interface Versioned {
  id: string;
  version: number;
}

/** How a master record is saved: its create and update requests, the update carrying a version. */
export interface MasterRecordApi<Record, Create, Update, Added = Record> {
  create(body: Create): Promise<Added>;
  /** Absent for a master that cannot change its records. */
  update?(id: string, body: Update & { version: number }): Promise<Record>;
  /** The answer to a create holds a secret, so nothing of it is kept once its dialog is gone. */
  createAnswersSecret?: true;
}

/** A change to a record, sent with the version the dialog was opened on. */
export interface MasterRecordChange<Update> {
  record: Versioned;
  body: Update;
}

// Saving can move a record between pages or out of a filter, and can change what other forms
// offer, so the entity's queries and every choice offering it reload. A failed save reloads too:
// after a version conflict the list must show the newer data, or reopening the dialog would send
// the same stale version again. A save refused for lack of a Permission changed nothing, and /me is
// already being read again (createAppQueryClient), which a reload would do a second time.
export function useSaveMasterRecord<Record, Create, Update, Added = Record>(
  entity: Entity,
  api: MasterRecordApi<Record, Create, Update, Added>,
) {
  const queryClient = useQueryClient();
  const reload = (error: Error | null) =>
    error instanceof PermissionDeniedError ? undefined : invalidateEntity(queryClient, entity);
  const onSettled = (_saved: unknown, error: Error | null) => reload(error);
  const create = useMutation({
    mutationFn: (body: Create) => api.create(body),
    ...(api.createAnswersSecret
      ? {
          gcTime: 0,
          // Not waited for: a secret is shown as it arrives, however long the reload takes.
          onSettled: (_saved: Added | undefined, error: Error | null) => {
            void reload(error);
          },
        }
      : { onSettled }),
  });
  const update = useMutation({
    mutationFn: ({ record, body }: MasterRecordChange<Update>) => {
      if (api.update === undefined) {
        throw new Error('this master cannot change its records');
      }
      return api.update(record.id, { ...body, version: record.version });
    },
    onSettled,
  });
  return { create, update };
}
