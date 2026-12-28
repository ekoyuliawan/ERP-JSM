import type { Icon as PhosphorIcon } from '@phosphor-icons/react';

import styles from './StatusLabel.module.css';

interface StatusLabelProps {
  Icon: PhosphorIcon;
  /**
   * The colour of the words, named after the Document Status that has it, or `info`; that of the
   * text around them when left out.
   */
  tone?: 'draft' | 'submitted' | 'posted' | 'voided' | 'info';
  /** The status itself, for what reads the page rather than looks at it. */
  status?: string;
  children: React.ReactNode;
}

/** Where a record stands: an icon and its name on a wash of the status's colour. */
export function StatusLabel({ Icon, tone, status, children }: StatusLabelProps) {
  const colour = tone === undefined ? undefined : styles[tone];
  return (
    <span className={`${styles.status ?? ''} ${colour ?? ''}`} data-status={status}>
      <Icon aria-hidden size="1.15em" className={styles.icon} />
      {children}
    </span>
  );
}
