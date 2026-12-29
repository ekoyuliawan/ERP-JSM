import { Link } from '@tanstack/react-router';
import { Card, Typography } from 'antd';

import { useEveryCashAccount } from '../hooks/useCashAccounts';
import type { CashAccount } from '../lib/api/client';
import { formatDate, today } from '../lib/dates';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, sumAmounts } from '../lib/money';
import { generalLedgerSearchDefaults } from '../lib/reportSearch';
import { Amount } from './Amount';
import styles from './Home.module.css';
import { LoadedData } from './LoadedContent';

const text = messages.home;

/** How many cells the strip has beside the total; what does not fit shares the last. */
const cells = 4;

/** A nonaktif account that still holds money is part of what the books say the company has. */
function counts({ is_active, balance }: CashAccount): boolean {
  return is_active || balance !== '0';
}

/** Active ones first, each the larger balance first: what does not fit is what matters least. */
function inOrder(a: CashAccount, b: CashAccount): number {
  return Number(b.is_active) - Number(a.is_active) || compareAmounts(b.balance, a.balance);
}

/**
 * The balance today of each Rekening Kas/Bank, and their sum, in one strip. An account opens its
 * Buku Besar, or the list of accounts for a User who may not read the ledger.
 */
export function CashPosition({ ledger }: { ledger: boolean }) {
  const query = useEveryCashAccount();
  return (
    <section aria-label={text.cash} className={styles.section}>
      <Card styles={{ body: { padding: 0 } }}>
        <LoadedData message={text.cashLoadFailed} query={query}>
          {({ items, currency }) => {
            const accounts = items.filter(counts).sort(inOrder);
            if (accounts.length === 0) {
              return (
                <Typography.Paragraph type="secondary" className={styles.padded ?? ''}>
                  {items.length === 0 ? text.noCashAccounts : text.noHeldAccounts}
                </Typography.Paragraph>
              );
            }
            // The nonaktif ones share the last cell (4B); an active one joins them only for room.
            const active = accounts.filter(({ is_active }) => is_active);
            const fits = active.length + (active.length < accounts.length ? 1 : 0) <= cells;
            const shown = active.slice(0, fits ? cells : cells - 1);
            const others = accounts.slice(shown.length);
            const amount = (value: string) => (
              <Amount shown={formatAmount(value, currency.minor_unit)} />
            );
            const total = (list: readonly CashAccount[]) =>
              sumAmounts(list.map(({ balance }) => balance));
            return (
              <div className={styles.holdings}>
                <p className={styles.lead}>
                  <span className={styles.figureLabel}>
                    {text.cashAsOf(formatDate(today()), currency.code)}
                  </span>
                  <Link to="/cash-bank/accounts" className={styles.figure}>
                    {amount(total(accounts))}
                  </Link>
                </p>
                <ul className={styles.accounts}>
                  {shown.map((each) => (
                    <li key={each.id} className={styles.holding}>
                      <Link
                        {...(ledger
                          ? {
                              to: '/finance/general-ledger',
                              search: {
                                ...generalLedgerSearchDefaults,
                                account_id: each.account.id,
                              },
                            }
                          : { to: '/cash-bank/accounts' })}
                        className={styles.account}
                      >
                        <span className={styles.accountName}>{each.name}</span>
                        <span className={styles.accountBalance}>{amount(each.balance)}</span>
                      </Link>
                    </li>
                  ))}
                  {others.length > 0 && (
                    <li className={styles.holding}>
                      <Link to="/cash-bank/accounts" className={styles.account}>
                        <span className={styles.accountName}>
                          {others.every(({ is_active }) => !is_active)
                            ? text.otherInactiveAccounts(others.length)
                            : text.otherAccounts(others.length)}
                        </span>
                        <span className={styles.accountBalance}>{amount(total(others))}</span>
                      </Link>
                    </li>
                  )}
                </ul>
              </div>
            );
          }}
        </LoadedData>
      </Card>
    </section>
  );
}
