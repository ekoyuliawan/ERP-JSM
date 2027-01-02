import { Link } from '@tanstack/react-router';
import { Button, Table, type TableColumnsType } from 'antd';
import { type ReactNode, useCallback, useId, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import { usePrinting } from '../hooks/usePrinting';
import type { JournalEntry, JournalEntryLine } from '../lib/api/client';
import { messages } from '../lib/messages';
import { isForeignEntry } from '../lib/journal';
import { formatAmount, sumAmounts } from '../lib/money';
import { can } from '../lib/permissions';
import { Amount } from './Amount';
import { CutText } from './CutText';
import styles from './JournalEntryCard.module.css';
import { LineCostCenter, SheetLines } from './SheetLines';

const text = messages.journalEntry;

interface JournalEntryCardProps {
  title: string;
  /** Beside the title, e.g. when a Jurnal Pembalik was made. */
  help?: string;
  /** Without it, an entry that is not in the ledger yet: nothing leads into the Buku Besar. */
  ledgerText?: string | undefined;
  totalText: string;
  entry: Pick<JournalEntry, 'entry_date' | 'lines'>;
  /** Decimals of the Base Currency, which every amount_base is in. */
  minorUnit: number;
  /** Its lines say again what stands above it: they are shown when asked for. */
  folded?: boolean;
}

/** The Account's General Ledger on the entry's date, where a line is recorded. */
const ledgerOf = (account: JournalEntryLine['account'], date: string) =>
  ({
    to: '/finance/general-ledger',
    search: {
      account_id: account.id,
      date_from: date,
      date_to: date,
      cost_center_id: '',
      page: 1,
    },
  }) as const;

/** A line with its place in the entry, which is also its row key. */
interface NumberedLine extends JournalEntryLine {
  no: number;
}

/** The card of a journal under its title, with `help` beside it. */
export function JournalCard({
  title,
  help,
  folded = false,
  children,
}: {
  title: string;
  help?: ReactNode;
  folded?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const [shown, setShown] = useState(!folded);
  // Paper has every row and no button, folded on screen or not.
  const printing = usePrinting();
  const open = shown || printing;
  return (
    <section aria-labelledby={id} className={styles.card}>
      <div className={open ? styles.head : styles.foldedHead}>
        <h2 id={id} className={styles.title}>
          {title}
        </h2>
        {folded && !printing && (
          <Button
            type="link"
            className={styles.toggle ?? ''}
            aria-expanded={open}
            onClick={() => {
              setShown(!shown);
            }}
          >
            {open ? text.hideLines : text.showLines}
          </Button>
        )}
        {help}
      </div>
      {open && children}
    </section>
  );
}

/**
 * A posted document's Journal Entry under its sheet: each line's Account and Pusat Biaya, then what
 * it debits or credits, with both totals. A User who may read the Buku Besar gets each Account as a
 * link into it.
 */
export function JournalEntryCard({
  title,
  help,
  ledgerText,
  totalText,
  entry,
  minorUnit,
  folded = false,
}: JournalEntryCardProps) {
  const me = useMe();
  const reads =
    ledgerText !== undefined && me.data !== undefined && can(me.data, 'journal_entry.read');
  const money = (amount: string) => <Amount shown={formatAmount(amount, minorUnit)} />;
  const lines = entry.lines.map((line, index) => ({ ...line, no: index + 1 }));
  const sideTotal = (side: JournalEntryLine['side']) =>
    money(
      sumAmounts(entry.lines.filter((line) => line.side === side).map((line) => line.amount_base)),
    );
  const first = entry.lines[0];
  return (
    <JournalCard
      title={title}
      folded={folded}
      help={
        <>
          {help !== undefined && (
            // Where no link ends the head, this does.
            <span className={ledgerText === undefined ? styles.endHelp : styles.help}>{help}</span>
          )}
          {isForeignEntry(entry) && <span className={styles.help}>{text.baseAmounts}</span>}
          {reads && first !== undefined && (
            <Link
              {...ledgerOf(first.account, entry.entry_date)}
              className={styles.ledger}
              // A Buku Besar is of one Akun: the first line's, which the document is about.
              title={text.refLabel(first.account.code, first.account.name)}
            >
              {ledgerText}
            </Link>
          )}
        </>
      }
    >
      <SheetLines<NumberedLine>
        rowKey="no"
        label={title}
        anchored={false}
        tableLayout="fixed"
        minWidth={560}
        columns={columns(entry, minorUnit, reads)}
        dataSource={lines}
        summary={() => (
          <Table.Summary.Row className={styles.total ?? ''}>
            <Table.Summary.Cell index={0} colSpan={2}>
              {totalText}
            </Table.Summary.Cell>
            <Table.Summary.Cell index={2} align="right">
              {sideTotal('DEBIT')}
            </Table.Summary.Cell>
            <Table.Summary.Cell index={3} align="right">
              {sideTotal('CREDIT')}
            </Table.Summary.Cell>
          </Table.Summary.Row>
        )}
      />
    </JournalCard>
  );
}

/**
 * A line's Akun, whose name takes the room it needs first, with its memo in what is left. A memo
 * left less than a few words of room is not drawn: it then comes with the name, as shown whole on
 * hover and focus, read out, and printed.
 */
function AccountCell({
  name,
  memo,
  to,
}: {
  name: string;
  memo: string | undefined;
  /** For a User who reads the Buku Besar. */
  to?: ReturnType<typeof ledgerOf>;
}) {
  const [crowded, setCrowded] = useState(false);
  // The room the memo is left does not depend on what is drawn in it, so this settles at once.
  const measured = useCallback((room: HTMLElement | null) => {
    if (room === null) {
      return;
    }
    const sizes = new ResizeObserver(() => {
      // Nothing is laid out, such as a folded card: there is no room to judge.
      if (room.parentElement?.clientWidth) {
        const css = getComputedStyle(room);
        // A few words of room, after the space that parts it from the name.
        const least = ['--ant-line-note-width', '--ant-margin-xs']
          .map((name) => parseFloat(css.getPropertyValue(name)))
          .reduce((sum, width) => sum + width);
        setCrowded(room.clientWidth < least);
      }
    });
    sizes.observe(room);
    return () => {
      sizes.disconnect();
    };
  }, []);
  const also = crowded && memo !== undefined ? [memo] : undefined;
  return (
    <div className={styles.account}>
      {to === undefined ? (
        <span className={styles.name}>
          <CutText whole={name} also={also} focusable />
        </span>
      ) : (
        <Link {...to} className={styles.name}>
          <CutText whole={name} also={also} />
        </Link>
      )}
      {memo !== undefined && (
        <span ref={measured} className={styles.memo}>
          {!crowded && <CutText whole={memo} focusable />}
        </span>
      )}
    </div>
  );
}

function columns(
  entry: Pick<JournalEntry, 'entry_date' | 'lines'>,
  minorUnit: number,
  reads: boolean,
): TableColumnsType<NumberedLine> {
  return [
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, { account, memo }) => (
        <AccountCell
          name={text.refLabel(account.code, account.name)}
          memo={memo}
          {...(reads && { to: ledgerOf(account, entry.entry_date) })}
        />
      ),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      // Set on the column: with a fixed layout the sheet's Table takes no width from a cell's class.
      width: 'var(--ant-short-name-width)',
      render: (_, { cost_center: center }) =>
        center === undefined ? '–' : <LineCostCenter costCenter={center} />,
    },
    ...(['DEBIT', 'CREDIT'] as const).map((side) => ({
      title: text.side[side],
      key: side.toLowerCase(),
      align: 'right' as const,
      // A bold total of 13 digits is wider than a line's figure.
      width: 'calc(var(--ant-amount-column-width) + var(--ant-padding-lg))',
      className: styles.amount ?? '',
      render: (_: unknown, line: NumberedLine) =>
        line.side === side ? (
          <Amount shown={formatAmount(line.amount_base, minorUnit)} />
        ) : (
          <span className={styles.none}>–</span>
        ),
    })),
  ];
}
