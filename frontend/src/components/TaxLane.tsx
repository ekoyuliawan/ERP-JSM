import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import { Typography } from 'antd';
import type { ReactNode } from 'react';

import styles from './TaxLane.module.css';

/**
 * The taxes of one line, in the lane under a line grid: its name first, then its isian. `empty` says
 * why there are none.
 */
export function TaxLane({
  title,
  empty,
  children,
}: {
  title: string;
  empty?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-label={title} className={styles.lane}>
      <Typography.Text strong aria-hidden>
        {title}
      </Typography.Text>
      {empty !== undefined && (
        <Typography.Text type="secondary" aria-hidden>
          {empty}
        </Typography.Text>
      )}
      {children}
    </div>
  );
}

/** Beside a choice in a line grid: what of the line's taxes the User changed. */
export function TaxMark({ said }: { said: string }) {
  return (
    <span role="img" aria-label={said} title={said} className={styles.mark}>
      <WarningIcon aria-hidden weight="fill" />
    </span>
  );
}
