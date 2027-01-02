import { LockSimpleIcon } from '@phosphor-icons/react/dist/csr/LockSimple';
import { LockSimpleOpenIcon } from '@phosphor-icons/react/dist/csr/LockSimpleOpen';

import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { shortMonthYear } from '../lib/months';
import styles from './OpenPeriod.module.css';

/** From which month on the books are open, to every User: whoever types a date needs it. */
export function OpenPeriod({ me }: { me: Me }) {
  const openSince = me.open_since;
  // Nothing can be posted then: said as what asks for attention, not as the usual.
  if (openSince === undefined) {
    return (
      <span className={`${styles.period ?? ''} ${styles.none ?? ''}`}>
        <LockSimpleIcon aria-hidden />
        {messages.nav.noOpenPeriod}
      </span>
    );
  }
  return (
    <span className={styles.period}>
      <LockSimpleOpenIcon aria-hidden />
      {messages.nav.openPeriod(shortMonthYear(openSince))}
    </span>
  );
}
