import { ProhibitIcon } from '@phosphor-icons/react/dist/csr/Prohibit';
import { Link } from '@tanstack/react-router';
import { Spin, Typography } from 'antd';
import { useId } from 'react';

import { useEveryCashAccount } from '../hooks/useCashAccounts';
import type { CashAccount } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount, sumAmounts } from '../lib/money';
import { generalLedgerSearchDefaults } from '../lib/reportSearch';
import { Amount } from './Amount';
import styles from './Home.module.css';
import { LoadedContent } from './LoadedContent';
import { StatusLabel } from './StatusLabel';

const text = messages.home;

/** A nonaktif account that still holds money is part of what the books say the company has. */
function counts({ is_active, balance }: CashAccount): boolean {
  return is_active || balance !== '0';
}

/**
 * The balance today of each Rekening Kas/Bank, and their sum, in the frame as a document's figures
 * are. An account opens its Buku Besar, or the list of accounts for a User who may not read the
 * ledger.
 */
export function CashPosition({ ledger }: { ledger: boolean }) {
  const query = useEveryCashAccount();
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.cash}>
      <h2 id={id} className={styles.cashTitle}>
        {text.cash}
      </h2>
      <LoadedContent message={text.cashLoadFailed} query={query}>
        {() => {
          if (query.data === undefined) {
            return <Spin />;
          }
          const { items, currency } = query.data;
          const accounts = items.filter(counts);
          if (accounts.length === 0) {
            return (
              <Typography.Paragraph type="secondary">
                {items.length === 0 ? text.noCashAccounts : text.noHeldAccounts}
              </Typography.Paragraph>
            );
          }
          const amount = (value: string) => (
            <Amount shown={formatAmount(value, currency.minor_unit)} />
          );
          return (
            <div className={styles.holdings}>
              <p className={styles.lead}>
                <Link to="/cash-bank/accounts" className={styles.figure}>
                  {amount(sumAmounts(accounts.map(({ balance }) => balance)))}
                </Link>
              </p>
              <ul className={styles.accounts}>
                {accounts.map((each) => (
                  <li key={each.id} className={styles.holding}>
                    <Link
                      {...(ledger
                        ? {
                            to: '/finance/general-ledger',
                            search: { ...generalLedgerSearchDefaults, account_id: each.account.id },
                          }
                        : { to: '/cash-bank/accounts' })}
                      className={styles.account}
                    >
                      <span className={styles.accountName}>
                        {each.name}
                        {!each.is_active && (
                          <>
                            {' '}
                            <StatusLabel Icon={ProhibitIcon} tone="voided">
                              {text.inactive}
                            </StatusLabel>
                          </>
                        )}
                      </span>
                      <span className={styles.accountBalance}>{amount(each.balance)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          );
        }}
      </LoadedContent>
    </section>
  );
}
