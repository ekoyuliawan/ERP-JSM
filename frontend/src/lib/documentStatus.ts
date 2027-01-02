import type { ApprovalState, DocumentStatus } from './api/client';
import { messages } from './messages';

export interface Standing {
  status: DocumentStatus;
  /** Of a Diajukan one whose kind needs an Approval: once it has one, it reads Disetujui. */
  approval?: ApprovalState | undefined;
  returned?: boolean | undefined;
  /** A list says of a Draf saved incomplete that it is, unless it says it was sent back. */
  provisional?: boolean | undefined;
}

/** What stands for a document's status, and the words that say it. */
export function documentStanding({
  status,
  approval,
  returned = false,
  provisional = false,
}: Standing) {
  if (returned && status === 'DRAFT') {
    return { kind: 'returned', name: messages.sourceDocument('').returnedLabel } as const;
  }
  if (provisional && status === 'DRAFT') {
    return { kind: 'incomplete', name: messages.documentForm.incompleteLabel } as const;
  }
  if (approval === 'APPROVED' && status === 'SUBMITTED') {
    return { kind: 'approved', name: messages.sourceDocument('').approvedLabel } as const;
  }
  return { kind: 'plain', name: messages.documentStatus[status] } as const;
}
