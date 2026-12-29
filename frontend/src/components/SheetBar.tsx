import type { ReactNode } from 'react';

import { messages } from '../lib/messages';
import styles from './SheetWorkspace.module.css';

/**
 * The bar at the foot of a page that is worked in: what to know before finishing at its start, the
 * figures it is finished on, then the buttons, always in sight.
 */
export function SheetBar({
  message,
  figures,
  children,
}: {
  message: ReactNode;
  figures?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div role="group" aria-label={messages.documentForm.barLabel} className={styles.bar}>
      <div className={styles.message}>{message}</div>
      <div className={styles.end}>
        {figures !== undefined && <div className={styles.figures}>{figures}</div>}
        <div className={styles.actions}>{children}</div>
      </div>
    </div>
  );
}
