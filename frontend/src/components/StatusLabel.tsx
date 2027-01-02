import type { Icon as PhosphorIcon } from '@phosphor-icons/react';

import styles from './StatusLabel.module.css';

interface StatusLabelProps {
  Icon: PhosphorIcon;
  /**
   * The colour of the icon, named after the Document Status that has it, or what it asks for; that of the
   * text around them when left out.
   */
  tone?: 'draft' | 'submitted' | 'posted' | 'attention' | 'voided' | 'error' | 'info';
  /** Drawn solid, as a state reached or work waiting is; in outline when left out. */
  solid?: boolean;
  /** The status itself, for what reads the page rather than looks at it. */
  status?: string;
  /** Where the row has no room for the name: it is still read out. */
  iconOnly?: boolean;
  children: React.ReactNode;
}

/** Where a record stands: a coloured icon and its name, without a background. */
export function StatusLabel({
  Icon,
  tone,
  solid = false,
  status,
  iconOnly = false,
  children,
}: StatusLabelProps) {
  const colour = tone === undefined ? undefined : styles[tone];
  return (
    <span className={styles.status}>
      <Icon
        aria-hidden
        {...(solid && { weight: 'fill' as const })}
        className={`${styles.icon ?? ''} ${colour ?? ''}`}
      />
      <span className={iconOnly ? styles.said : styles.name} data-status={status}>
        {children}
      </span>
    </span>
  );
}
