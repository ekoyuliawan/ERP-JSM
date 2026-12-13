import { Tag } from 'antd';

import type { ManualJournalStatus } from '../lib/api/client';

/**
 * The Document Status every transaction document shares. The API spells it out per document
 * (SalesInvoiceStatus is the same enum), so a document whose statuses drift fails to typecheck
 * here.
 */
type DocumentStatus = ManualJournalStatus;

const colors: Record<DocumentStatus, string> = {
  DRAFT: 'default',
  SUBMITTED: 'processing',
  POSTED: 'success',
  VOIDED: 'error',
};

interface DocumentStatusTagProps {
  status: DocumentStatus;
  /** What the document's own messages call each status. */
  labels: Record<DocumentStatus, string>;
}

/** A document's Document Status, colored the same for every kind of document. */
export function DocumentStatusTag({ status, labels }: DocumentStatusTagProps) {
  return <Tag color={colors[status]}>{labels[status]}</Tag>;
}
