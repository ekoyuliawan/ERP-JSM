import { Button, Typography } from 'antd';
import type { ReactNode } from 'react';

import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { messages } from '../lib/messages';
import { Amount } from './Amount';
import styles from './SelectionBar.module.css';

const text = messages.documentList;

interface SelectionBarProps {
  /** Such as "4 faktur dipilih". */
  chosen: string;
  /** Their Total as formatAmount writes it. */
  total: string;
  /** What `total` adds up, where that is not the documents' Total. */
  totalLabel?: string;
  /** What can be done to them. */
  children: ReactNode;
  onClear: () => void;
  /** The id of where the focus goes when the bar leaves with it. */
  focusTo: string;
}

/** Over a list's table while rows are chosen, in place of its queues and filters. */
export function SelectionBar({
  chosen,
  total,
  totalLabel = text.chosenTotal,
  children,
  onClear,
  focusTo,
}: SelectionBarProps) {
  const keepFocus = useKeepFocusInPage(focusTo);
  return (
    <div ref={keepFocus} role="region" aria-label={text.selectionActions} className={styles.bar}>
      <Typography.Text>
        <strong>{chosen}</strong>, {totalLabel} <Amount shown={total} />
      </Typography.Text>
      {children}
      <Button type="link" className={styles.clear ?? ''} onClick={onClear}>
        {text.clearSelection}
      </Button>
    </div>
  );
}
