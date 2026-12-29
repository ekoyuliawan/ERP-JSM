import { LockSimpleOpenIcon } from '@phosphor-icons/react/dist/csr/LockSimpleOpen';

import { useOpenSince } from '../hooks/useFiscalYears';
import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { shortMonthYear } from '../lib/months';
import { can } from '../lib/permissions';
import styles from './OpenPeriod.module.css';

/** From which month on the books are open, to a User who may know. Nothing until it is known. */
export function OpenPeriod({ me }: { me: Me }) {
  const { data: openSince } = useOpenSince(can(me, 'fiscal_period.read'));
  if (openSince === undefined) {
    return null;
  }
  return (
    <span className={styles.period}>
      <LockSimpleOpenIcon aria-hidden />
      {openSince === null
        ? messages.nav.noOpenPeriod
        : messages.nav.openPeriod(shortMonthYear(openSince))}
    </span>
  );
}
