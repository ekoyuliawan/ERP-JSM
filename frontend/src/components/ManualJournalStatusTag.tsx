import { Tag } from 'antd';

import type { ManualJournalStatus } from '../lib/api/client';
import { messages } from '../lib/messages';

const colors: Record<ManualJournalStatus, string> = {
  DRAFT: 'default',
  SUBMITTED: 'processing',
  POSTED: 'success',
  VOIDED: 'error',
};

export function ManualJournalStatusTag({ status }: { status: ManualJournalStatus }) {
  return <Tag color={colors[status]}>{messages.manualJournals.status[status]}</Tag>;
}
