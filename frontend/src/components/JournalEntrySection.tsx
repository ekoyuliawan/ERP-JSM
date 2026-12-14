import { Link } from '@tanstack/react-router';
import { Table, type TableColumnsType, theme } from 'antd';

import type { JournalEntry, JournalEntryLine } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';

const text = messages.journalEntry;

/** A Journal Entry line with its 1-based place in the entry, which is also its row key. */
interface NumberedEntryLine extends JournalEntryLine {
  no: number;
}

function entryLineColumns(
  entryDate: string,
  minorUnit: number,
): TableColumnsType<NumberedEntryLine> {
  const amountOn = (line: NumberedEntryLine, side: JournalEntryLine['side']) =>
    line.side === side ? formatAmount(line.amount_base, minorUnit) : '';
  return [
    { title: text.lineNumberLabel, dataIndex: 'no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      // The Account's General Ledger on the entry's date, where this line is recorded.
      render: (_, { account }) => (
        <Link
          to="/finance/general-ledger"
          search={{
            account_id: account.id,
            date_from: entryDate,
            date_to: entryDate,
            cost_center_id: '',
            page: 1,
          }}
        >
          {text.refLabel(account.code, account.name)}
        </Link>
      ),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? '' : text.refLabel(cost_center.code, cost_center.name),
    },
    { title: text.memoLabel, dataIndex: 'memo', key: 'memo' },
    {
      title: text.side.DEBIT,
      key: 'debit',
      align: 'right',
      render: (_, line) => amountOn(line, 'DEBIT'),
    },
    {
      title: text.side.CREDIT,
      key: 'credit',
      align: 'right',
      render: (_, line) => amountOn(line, 'CREDIT'),
    },
  ];
}

interface JournalEntrySectionProps {
  /** Ids the section's heading, which names it. */
  id: string;
  title: string;
  help: string;
  entry: JournalEntry;
  /** Decimals of the Base Currency, which every amount_base is in. */
  minorUnit: number;
}

/** A posted document's Journal Entry, each Account linking to its General Ledger. */
export function JournalEntrySection({
  id,
  title,
  help,
  entry,
  minorUnit,
}: JournalEntrySectionProps) {
  const { token } = theme.useToken();
  return (
    <section aria-labelledby={id} style={{ marginTop: token.marginLG }}>
      <h2 id={id} style={{ fontSize: token.fontSizeHeading5 }}>
        {title}
      </h2>
      <p style={{ color: token.colorTextSecondary }}>{help}</p>
      <Table<NumberedEntryLine>
        rowKey="no"
        columns={entryLineColumns(entry.entry_date, minorUnit)}
        dataSource={entry.lines.map((line, index) => ({ ...line, no: index + 1 }))}
        pagination={false}
      />
    </section>
  );
}
