import { Typography } from 'antd';

import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';

const text = messages.salesInvoices;

interface EstimatedPph23Props {
  amount: string;
  minorUnit: number;
}

/**
 * The PPh 23 a withholding Customer is expected to deduct, under the document's totals: an
 * estimate to read, never one of the amounts the invoice owes.
 */
export function EstimatedPph23({ amount, minorUnit }: EstimatedPph23Props) {
  return (
    <>
      <span style={{ whiteSpace: 'nowrap' }}>
        <span id="sales-invoice-estimated-pph23">{text.estimatedPph23Label}</span>:{' '}
        <output aria-labelledby="sales-invoice-estimated-pph23">
          {formatAmount(amount, minorUnit)}
        </output>
      </span>
      <Typography.Text type="secondary">{text.estimatedPph23Help}</Typography.Text>
    </>
  );
}
