import { Typography } from 'antd';

import type { KeyHint } from '../lib/shortcuts';
import styles from './KeyHints.module.css';

/** The keys that work on the screen, each with what it does, where the User can see them. */
export function KeyHints({ hints }: { hints: readonly KeyHint[] }) {
  return (
    <div className={styles.hints}>
      {hints.map(({ keys, does }) => (
        <span key={keys}>
          <Typography.Text keyboard>{keys}</Typography.Text>{' '}
          <Typography.Text type="secondary">{does}</Typography.Text>
        </span>
      ))}
    </div>
  );
}
