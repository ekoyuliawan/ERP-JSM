import type { TableColumnsType } from 'antd';

import type { BankReconciliationLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { ReportName } from './ReportTable';
import { growClass } from './ReportSheet';

const text = messages.bankReconciliations;

/** `words` without the word `number`. */
const without = (words: string, number: string | undefined) =>
  words
    .split(' ')
    .filter((word) => word !== number)
    .join(' ');

/** The columns of a reconciliation's lines that every view of them shows. */
export function reconciliationLineColumns(
  format: (amount: string) => string,
  /** For the column of dates, e.g. to keep each date whole. */
  dateClassName = '',
  /** On paper a number stays whole, and the words beside it do not say it again (#712). */
  printed = false,
): TableColumnsType<BankReconciliationLine> {
  return [
    {
      title: text.dateColumn,
      key: 'date',
      className: dateClassName,
      render: (_, { entry_date }) => formatDate(entry_date),
    },
    {
      title: text.numberColumn,
      dataIndex: 'source_number',
      key: 'number',
      ...(printed && { className: dateClassName }),
    },
    {
      title: text.descriptionColumn,
      key: 'description',
      className: growClass,
      // On paper the words take what the other columns leave; a report's sheet says so by class.
      ...(printed && { width: '100%' }),
      render: (_, { description, memo, source_number }) => {
        const said = printed ? without(description, source_number) : description;
        return <ReportName>{memo === undefined ? said : `${said} — ${memo}`}</ReportName>;
      },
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
