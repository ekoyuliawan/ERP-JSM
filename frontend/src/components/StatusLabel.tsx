import type { Icon as PhosphorIcon } from '@phosphor-icons/react';

import styles from './StatusLabel.module.css';

interface StatusLabelProps {
  Icon: PhosphorIcon;
  /**
   * The colour of the icon, named after the Document Status that has it, or what it asks for; that of the
   * text around them when left out.
   */
  tone?: 'draft' | 'submitted' | 'posted' | 'attention' | 'voided' | 'info';
  /** The status itself, for what reads the page rather than looks at it. */
  status?: string;
  children: React.ReactNode;
}

/** Where a record stands: a coloured icon and its name, without a background. */
export function StatusLabel({ Icon, tone, status, children }: StatusLabelProps) {
  const colour = tone === undefined ? undefined : styles[tone];
  return (
    <span className={styles.status} data-status={status}>
      <Icon aria-hidden className={`${styles.icon ?? ''} ${colour ?? ''}`} />
      {children}
    </span>
  );
}
