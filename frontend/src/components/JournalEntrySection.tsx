import { Link } from '@tanstack/react-router';
import { Table, type TableColumnsType, theme } from 'antd';

import type { JournalEntry, JournalEntryLine } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { Amount } from './Amount';
import styles from './JournalEntrySection.module.css';
import { SideSection } from './SideSection';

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
      render: (_, { account }) => <LedgerLink account={account} date={entryDate} />,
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

/** The Account's General Ledger on the entry's date, where a line is recorded. */
function LedgerLink({ account, date }: { account: JournalEntryLine['account']; date: string }) {
  return (
    <Link
      to="/finance/general-ledger"
      search={{
        account_id: account.id,
        date_from: date,
        date_to: date,
        cost_center_id: '',
        page: 1,
      }}
    >
      {text.refLabel(account.code, account.name)}
    </Link>
  );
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

/**
 * The Journal Entry beside a document's sheet, one entry under another, where a table of six
 * columns does not fit.
 */
export function JournalEntryList({
  title,
  help,
  entry,
  minorUnit,
}: Omit<JournalEntrySectionProps, 'id'>) {
  return (
    <SideSection title={title}>
      <p className={styles.help}>{help}</p>
      <ol className={styles.lines}>
        {entry.lines.map((line, index) => (
          // Lines of one entry have no id of their own and never move.
          <li key={index} className={styles.line}>
            <LedgerLink account={line.account} date={entry.entry_date} />
            {line.cost_center !== undefined && (
              <div className={styles.secondary}>
                {text.refLabel(line.cost_center.code, line.cost_center.name)}
              </div>
            )}
            {line.memo !== undefined && <div className={styles.secondary}>{line.memo}</div>}
            <div className={styles.amount}>
              <span className={styles.secondary}>{text.side[line.side]}</span>
              <span>
                <Amount shown={formatAmount(line.amount_base, minorUnit)} />
              </span>
            </div>
          </li>
        ))}
      </ol>
    </SideSection>
  );
}
