import { Typography } from 'antd';

import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { estimatedPph23Caption } from '../lib/salesInvoiceForm';
import { ReadValue } from './ReadValue';

const text = messages.salesInvoices;

interface EstimatedPph23Props {
  amount: string;
  minorUnit: number;
}

/**
 * The PPh 23 a withholding Customer is expected to deduct: an estimate to read, never one of the
 * amounts the invoice owes.
 */
export function EstimatedPph23({ amount, minorUnit }: EstimatedPph23Props) {
  return (
    <>
      <span style={{ whiteSpace: 'nowrap' }}>
        <span id={estimatedPph23Caption.id}>{estimatedPph23Caption.label}</span>:{' '}
        <ReadValue aria-labelledby={estimatedPph23Caption.id}>
          {formatAmount(amount, minorUnit)}
        </ReadValue>
      </span>
      <Typography.Text type="secondary">{text.estimatedPph23Help}</Typography.Text>
    </>
  );
}
