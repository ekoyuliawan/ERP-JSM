import { Tag } from 'antd';

import type { SalesInvoiceStatus } from '../lib/api/client';
import { messages } from '../lib/messages';

const colors: Record<SalesInvoiceStatus, string> = {
  DRAFT: 'default',
  SUBMITTED: 'processing',
  POSTED: 'success',
  VOIDED: 'error',
};

export function SalesInvoiceStatusTag({ status }: { status: SalesInvoiceStatus }) {
  return <Tag color={colors[status]}>{messages.salesInvoices.status[status]}</Tag>;
}
