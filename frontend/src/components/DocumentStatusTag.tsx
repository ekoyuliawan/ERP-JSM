import { Tag } from 'antd';

/** The Document Status every transaction document moves through. */
type DocumentStatus = 'DRAFT' | 'SUBMITTED' | 'POSTED' | 'VOIDED';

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
