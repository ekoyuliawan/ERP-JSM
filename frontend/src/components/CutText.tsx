import { Tooltip } from 'antd';
import type { ReactNode } from 'react';

import { useCutText } from '../hooks/useCutText';
import styles from './CutText.module.css';

interface CutTextProps {
  /** The whole of it, shown while the pointer is on it or the keyboard on its row. */
  whole: string;
  /** What stands in the row, when it is more than the text or shorter. */
  children?: ReactNode;
  /** For a row the keyboard cannot rest on: the text is a Tab stop while it is cut. */
  focusable?: boolean;
  /** The whole says more than the row does, so the pointer is shown it also while nothing is cut. */
  more?: boolean;
  /** Cut at the start: of a document's number, the end is what tells it from the next. */
  keepsEnd?: boolean;
}

/** Words of the User's own on one line of a table: a long one ends in an ellipsis. */
export function CutText({
  whole,
  children = whole,
  focusable = false,
  more,
  keepsEnd = false,
}: CutTextProps) {
  const { ref, cut, open, onOpenChange } = useCutText(focusable ? whole : undefined, more);
  const shown = (
    <Tooltip
      title={whole}
      placement="bottomLeft"
      arrow={false}
      open={open}
      onOpenChange={onOpenChange}
      classNames={{ root: styles.whole ?? '' }}
    >
      <span
        ref={ref}
        className={styles.cut}
        {...(keepsEnd && { 'data-keeps-end': true })}
        {...(cut && { tabIndex: 0, 'data-own-words': true })}
        {...(more && { 'aria-hidden': true })}
      >
        {keepsEnd ? <bdi dir="ltr">{children}</bdi> : children}
      </span>
    </Tooltip>
  );
  if (!more) {
    return shown;
  }
  // What the row leaves out is still read out, and printed.
  return (
    <span className={styles.more}>
      {shown}
      <span className={styles.said}>{whole}</span>
    </span>
  );
}
