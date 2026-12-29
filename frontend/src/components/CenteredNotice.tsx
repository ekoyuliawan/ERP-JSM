import type { Icon as PhosphorIcon } from '@phosphor-icons/react';
import type { ReactNode } from 'react';

import styles from './CenteredNotice.module.css';

interface CenteredNoticeProps {
  Icon: PhosphorIcon;
  /** What there is to say, in a sentence. */
  children: ReactNode;
  hint?: ReactNode;
  action?: ReactNode;
}

/** What stands where the rows of a list would: an icon, why there are none, and what to do. */
export function CenteredNotice({ Icon, children, hint, action }: CenteredNoticeProps) {
  return (
    <div className={styles.notice}>
      <Icon aria-hidden size="1em" className={styles.icon ?? ''} />
      <div className={styles.said}>{children}</div>
      {hint !== undefined && <div className={styles.hint}>{hint}</div>}
      {action !== undefined && <div className={styles.action}>{action}</div>}
    </div>
  );
}
