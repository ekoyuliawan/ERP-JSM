import { NotebookIcon } from '@phosphor-icons/react/dist/csr/Notebook';
import { Link } from '@tanstack/react-router';

import type { JournalEntry, JournalEntryLine } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { Amount } from './Amount';
import styles from './JournalEntryList.module.css';
import { SideSection } from './SideSection';

const text = messages.journalEntry;

interface JournalEntryListProps {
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

/**
 * A posted document's Journal Entry beside its sheet, one line under another, where a table of six
 * columns does not fit; each Account links to its General Ledger.
 */
export function JournalEntryList({ title, help, entry, minorUnit }: JournalEntryListProps) {
  return (
    <SideSection title={title} Icon={NotebookIcon}>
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
