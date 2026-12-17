import { useMutation, useQueryClient } from '@tanstack/react-query';

import { type Entity, invalidateEntity } from '../lib/queryKeys';

/** A master record as of the version the User last saw. */
export interface Versioned {
  id: string;
  version: number;
}

/** How a master record is saved: its create and update requests, the update carrying a version. */
export interface MasterRecordApi<Record, Create, Update> {
  create(body: Create): Promise<Record>;
  update(id: string, body: Update & { version: number }): Promise<Record>;
}

/** A change to a record, sent with the version the dialog was opened on. */
export interface MasterRecordChange<Update> {
  record: Versioned;
  body: Update;
}

// Saving can move a record between pages or out of a filter, and can change what other forms
// offer, so the entity's queries and every choice offering it reload. A failed save reloads too:
// after a version conflict the list must show the newer data, or reopening the dialog would send
// the same stale version again.
export function useSaveMasterRecord<Record, Create, Update>(
  entity: Entity,
  api: MasterRecordApi<Record, Create, Update>,
) {
  const queryClient = useQueryClient();
  const onSettled = () => invalidateEntity(queryClient, entity);
  const create = useMutation({ mutationFn: (body: Create) => api.create(body), onSettled });
  const update = useMutation({
    mutationFn: ({ record, body }: MasterRecordChange<Update>) =>
      api.update(record.id, { ...body, version: record.version }),
    onSettled,
  });
  return { create, update };
}
