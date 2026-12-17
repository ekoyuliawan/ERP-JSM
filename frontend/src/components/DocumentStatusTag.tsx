import { Tag } from 'antd';

import type { DocumentStatus } from '../lib/api/client';
import { messages } from '../lib/messages';

const colors: Record<DocumentStatus, string> = {
  DRAFT: 'default',
  SUBMITTED: 'processing',
  POSTED: 'success',
  VOIDED: 'error',
};

/** A document's Document Status, labelled and colored the same for every kind of document. */
export function DocumentStatusTag({ status }: { status: DocumentStatus }) {
  return <Tag color={colors[status]}>{messages.documentStatus[status]}</Tag>;
}
