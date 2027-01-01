import { Typography } from 'antd';
import { useContext } from 'react';

import { FirstDrawing } from '../hooks/useFirstDrawing';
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
 * words is not read out. One that holds as the form opens stands from its first drawing, unread:
 * said a second later it would move what is under it (#749).
 */
export function SettledWarning({ type, message }: SettledWarningProps) {
  const heldFromStart = useContext(FirstDrawing);
  const said = useSettled(message, { heldFromStart });
  return (
    <Typography.Text type={type} role="status" className={styles.region ?? ''}>
      {said}
    </Typography.Text>
  );
}
