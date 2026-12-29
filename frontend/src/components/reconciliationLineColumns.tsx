import type { TableColumnsType } from 'antd';

import type { BankReconciliationLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { ReportName } from './ReportTable';
import { growClass } from './ReportSheet';

const text = messages.bankReconciliations;

/** The columns of a reconciliation's lines that every view of them shows. */
export function reconciliationLineColumns(
  format: (amount: string) => string,
  /** For the column of dates, e.g. to keep each date whole. */
  dateClassName = '',
): TableColumnsType<BankReconciliationLine> {
  return [
    {
      title: text.dateColumn,
      key: 'date',
      className: dateClassName,
      render: (_, { entry_date }) => formatDate(entry_date),
    },
    { title: text.numberColumn, dataIndex: 'source_number', key: 'number' },
    {
      title: text.descriptionColumn,
      key: 'description',
      className: growClass,
      render: (_, { description, memo }) => (
        <ReportName>{memo === undefined ? description : `${description} - ${memo}`}</ReportName>
      ),
    },
    {
      title: text.receiptColumn,
      key: 'receipt',
      align: 'end',
      render: (_, { side, amount }) => (side === 'DEBIT' ? format(amount) : null),
    },
    {
      title: text.paymentColumn,
      key: 'payment',
      align: 'end',
      render: (_, { side, amount }) => (side === 'CREDIT' ? format(amount) : null),
    },
  ];
}
