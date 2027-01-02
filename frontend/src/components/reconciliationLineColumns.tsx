import type { TableColumnsType } from 'antd';

import type { BankReconciliationLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { partyFirst, withoutNumber } from '../lib/journalWords';
import { messages } from '../lib/messages';
import { ReportName } from './ReportTable';
import { growClass } from './ReportSheet';

const text = messages.bankReconciliations;

/** The columns of a reconciliation's lines that every view of them shows. */
export function reconciliationLineColumns(
  format: (amount: string) => string,
  /** For the column of dates, e.g. to keep each date whole. */
  dateClassName = '',
  /** On paper a number stays whole, and the words beside it take what is left (#712). */
  printed = false,
  /** In a narrow window the row says the party first, without the words before it (#791). */
  narrow = false,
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
        const full = withoutNumber(description, source_number);
        const shown = narrow ? partyFirst(description, source_number) : full;
        const withMemo = (said: string) => (memo === undefined ? said : `${said} — ${memo}`);
        return (
          <ReportName whole={withMemo(full)} more={shown !== full}>
            {withMemo(shown)}
          </ReportName>
        );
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
