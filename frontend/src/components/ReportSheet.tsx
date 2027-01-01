import type { ReactNode } from 'react';

import { useScrollBox } from '../hooks/useScrollBox';
import { workScrollerId } from '../lib/pageScroller';
import styles from './ReportSheet.module.css';
import { ReportSheetContext } from './reportSheetContext';

/** The column of a name or description, which takes what the other columns leave. */
export const growClass = styles.grow ?? '';

/** The same column of a statement that stands beside a comparative. */
export const comparedClass = styles.compared ?? '';

/** A column of a Buku Besar, whose three columns of amounts need the room a narrow window has. */
export const ledgerClass = styles.ledger ?? '';

/** An amount column with no figure to size it, which keeps the room of an ordinary one. */
export const unfilledClass = styles.unfilled ?? '';

/** A column head as wide as `data-held`, a value its column may hold but does not show now. */
export const heldClass = styles.held ?? '';

/** Words that are cut only where they are longer than a name in a list. */
export const boundedClass = styles.bounded ?? '';

/** A column that stays at the end of the box, such as the total of an aging. */
export const pinnedEndClass = styles.pinnedEnd ?? '';
/** The words of a column head that take two lines where room is short, such as an aging's days overdue. */
export const foldingHeadClass = styles.folding ?? '';
/** The same head of a list's table, which folds at 1440px too. */
export const foldingListHeadClass = styles.foldingList ?? '';

/** A row that stays under the column heads. */
export const pinnedRowClass = styles.pinned ?? '';

/** A row that heads a part of a statement or sums it up. */
export const bandRowClass = styles.band ?? '';

/** Words shown whole up to a bound, whose column is as wide as they are. */
export const fittedClass = styles.fitted ?? '';

/** The pages of a long report, under its foot. */
export const pagerClass = styles.pager ?? '';

/** The result of a report that is several tables, under its box. */
export const resultClass = styles.result ?? '';

/** The figure in a result that the report is read for. */
export const resultStrongClass = styles.strong ?? '';

const tallBox = [styles.box, styles.tall].join(' ');

interface ReportSheetProps {
  /** Names the box to the keyboard. */
  label: string;
  /** What stands under the box whatever it scrolls to, such as a report's result. */
  foot?: ReactNode;
  /** The final total stands at the end of the window also over few rows. */
  footAtEnd?: boolean;
  children: ReactNode;
}

/**
 * The table of a report on screen: only this scrolls, under its column heads and above its final
 * total, and every table in it keeps a row to one line.
 */
export function ReportSheet({ label, foot, footAtEnd = false, children }: ReportSheetProps) {
  const box = useScrollBox(label);
  return (
    <ReportSheetContext value>
      <div
        ref={box}
        id={workScrollerId}
        data-scroll-restoration-id={workScrollerId}
        className={footAtEnd ? tallBox : styles.box}
      >
        <div className={styles.content}>{children}</div>
      </div>
      {foot}
    </ReportSheetContext>
  );
}
