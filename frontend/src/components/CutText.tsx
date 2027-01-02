import { Tooltip } from 'antd';
import type { ReactNode } from 'react';

import { useCutText } from '../hooks/useCutText';
import { wordsFit } from '../lib/words';
import styles from './CutText.module.css';

/** A text of more letters keeps room for a few words on paper, as ListTable sets it. */
const wordsRoom = 16;

interface CutTextProps {
  /** The whole of it, shown while the pointer is on it or the keyboard on its row. */
  whole: string;
  /** What stands in the row, when it is more than the text or shorter. */
  children?: ReactNode;
  /** For a row the keyboard cannot rest on: the text is a Tab stop while it is cut. */
  focusable?: boolean;
  /**
   * The whole says more than the row does, so the pointer is shown it also while nothing is cut,
   * and it is what readers are given and paper prints. `stop`: what it says more is worth a Tab
   * stop of a `focusable` text also while nothing is cut, and is shown for that stop alone, not for
   * its row.
   */
  more?: boolean | 'stop';
  /** Cut at the start: of a document's number, the end is what tells it from the next. */
  keepsEnd?: boolean;
  /**
   * What comes with it but has no place in the row: shown under the whole, read out after it, and
   * printed. With `focusable`, the text is then a Tab stop also while nothing is cut.
   */
  also?: readonly string[] | undefined;
  /** Where the whole opens: over a row's first text, so it does not cover the second's. */
  placement?: 'topLeft' | 'bottomLeft' | undefined;
}

/** Words of the User's own on one line of a table: a long one ends in an ellipsis. */
export function CutText({
  whole,
  children = whole,
  focusable = false,
  more,
  keepsEnd = false,
  also,
  placement = 'bottomLeft',
}: CutTextProps) {
  const rest = also ?? [];
  const beside = rest.length > 0;
  const says = more !== undefined && more !== false;
  const { ref, cut, open, onOpenChange } = useCutText(
    focusable ? whole : undefined,
    says || beside,
    more === 'stop' && !beside,
  );
  // Readers are given the `.said` text instead of the row's. What is hidden from them cannot hold the
  // focus, so the stop then stands around both.
  const hidden = says;
  const stop =
    cut || (focusable && (beside || more === 'stop'))
      ? { tabIndex: 0, 'data-own-words': true as const }
      : undefined;
  // A table on paper may then keep each word in one piece (ListTable).
  const words = {
    ...(wordsFit(whole) && { 'data-short-words': true as const }),
    ...(whole.length > wordsRoom && { 'data-long-text': true as const }),
  };
  const shown = (
    <Tooltip
      title={beside ? [whole, ...rest].map((each, index) => <div key={index}>{each}</div>) : whole}
      placement={placement}
      arrow={false}
      open={open}
      onOpenChange={onOpenChange}
      classNames={{ root: styles.whole ?? '' }}
    >
      <span
        ref={ref}
        className={styles.cut}
        {...words}
        {...(keepsEnd && { 'data-keeps-end': true })}
        {...(!hidden && stop)}
        {...(hidden && { 'aria-hidden': true })}
      >
        {keepsEnd ? <bdi dir="ltr">{children}</bdi> : children}
      </span>
    </Tooltip>
  );
  if (!beside && !hidden) {
    return shown;
  }
  // What the row leaves out is still read out, and printed.
  return (
    <span className={styles.more} {...(hidden && stop)}>
      {shown}
      <span className={styles.said} {...(hidden && words)}>
        {hidden && <span className={styles.saidLine}>{whole}</span>}
        {rest.map((each, index) => (
          <span key={index} className={styles.saidLine}>
            {each}
          </span>
        ))}
      </span>
    </span>
  );
}
