import { Typography } from 'antd';

import { useSettled } from '../hooks/useSettled';
import styles from './SettledWarning.module.css';

interface SettledWarningProps {
  type: 'warning' | 'danger';
  /** Null while there is nothing to warn about. */
  message: string | null;
}

/**
 * A warning about a figure being typed. It is read out once, after the typing stops, and goes as
 * soon as it no longer holds. Draw it also without a message: a region that arrives with its
 * words is not read out.
 */
export function SettledWarning({ type, message }: SettledWarningProps) {
  return (
    <Typography.Text type={type} role="status" className={styles.region ?? ''}>
      {useSettled(message)}
    </Typography.Text>
  );
}
