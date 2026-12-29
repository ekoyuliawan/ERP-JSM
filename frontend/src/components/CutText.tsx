import { Tooltip } from 'antd';
import type { ReactNode } from 'react';

import { useCutText } from '../hooks/useCutText';
import styles from './CutText.module.css';

interface CutTextProps {
  /** The whole of it, shown while the pointer is on it or the keyboard on its row. */
  whole: string;
  /** What stands in the row, when it is more than the text or shorter. */
  children?: ReactNode;
}

/** Words of the User's own on one line of a table: a long one ends in an ellipsis. */
export function CutText({ whole, children = whole }: CutTextProps) {
  const { ref, open, onOpenChange } = useCutText();
  return (
    <Tooltip
      title={whole}
      placement="bottomLeft"
      arrow={false}
      open={open}
      onOpenChange={onOpenChange}
      classNames={{ root: styles.whole ?? '' }}
    >
      <span ref={ref} className={styles.cut}>
        {children}
      </span>
    </Tooltip>
  );
}
