import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleDashedIcon } from '@phosphor-icons/react/dist/csr/CircleDashed';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { Typography } from 'antd';
import type { ReactNode } from 'react';

import { useSettled } from '../hooks/useSettled';
import { useStickyFoot } from '../hooks/useStickyHead';
import { messages } from '../lib/messages';
import styles from './FormBar.module.css';

const text = messages.documentForm;

/** The longest thing said at the start of the bar that may turn to more lines for the figures. */
const briefLength = 40;

const marks = {
  ready: CheckCircleIcon,
  open: CircleDashedIcon,
  wrong: WarningCircleIcon,
};

/** How a document's form stands, while a save has nothing against it. */
export interface FormStanding {
  isReady: boolean;
  /** Each said apart, such as "Seimbang" and "Siap diajukan". */
  said: readonly string[];
  /** Each on a line of its own under them, such as a tax that differs from what is worked out. */
  notes?: readonly string[] | undefined;
  /** Stays under the count of wrong isian, which hides the rest of what is said. */
  besideCount?: string | undefined;
}

interface FormBarProps {
  /** How many mistakes the save just refused still has; 0 for none. */
  errorCount: number;
  /** How many saves were asked for: each one that is refused says its count at once. */
  submitCount: number;
  total: ReactNode;
  /** Said at the start of the bar, with a mark; left out on a form that does not tell. */
  standing?: FormStanding;
  /**
   * Said after how the form stands, and read out when it comes, such as that a Draf was saved; on
   * a bar with `standing` only.
   */
  saved?: string | undefined;
  /** The keys that save, at the start of the bar. */
  hints: ReactNode;
  children: ReactNode;
}

/** The bar at the foot of a document's form: its Total and the ways to save it, always in sight. */
export function FormBar({
  errorCount,
  submitCount,
  total,
  standing,
  saved,
  hints,
  children,
}: FormBarProps) {
  const bar = useStickyFoot();
  // While the User puts the fields right, a lower count waits for the typing to stop.
  const counted = useSettled(errorCount > 0 ? errorCount : null, {
    firstAtOnce: true,
    atOnceOnChangeOf: submitCount,
  });
  const count = (
    <Typography.Text type="danger" role="alert">
      {counted === null ? null : text.errorCount(counted)}
    </Typography.Text>
  );
  const mark = counted !== null ? 'wrong' : standing?.isReady === true ? 'ready' : 'open';
  const Mark = marks[mark];
  const besideCount =
    counted === null || standing?.besideCount === undefined ? undefined : [standing.besideCount];
  const isBrief =
    standing !== undefined &&
    [...standing.said, ...(standing.notes ?? []), ...(besideCount ?? [])].every(
      (part) => part.length <= briefLength,
    );
  return (
    <div ref={bar} data-form-bar="" role="group" aria-label={text.barLabel} className={styles.bar}>
      {standing === undefined ? (
        <div className={styles.start}>
          {hints}
          {/* The mark and its count stay together where the bar wraps. */}
          <span className={styles.counted}>
            {counted !== null && (
              <WarningCircleIcon
                aria-hidden
                weight="fill"
                className={styles.mark}
                data-mark="wrong"
              />
            )}
            {count}
          </span>
        </div>
      ) : (
        <div
          className={styles.standing}
          data-brief={isBrief || undefined}
          data-saved={saved !== undefined || undefined}
        >
          <Mark
            aria-hidden
            weight={mark === 'open' ? 'regular' : 'fill'}
            className={styles.mark}
            data-mark={mark}
          />
          <div>
            <div className={styles.said}>
              {count}
              {counted === null && standing.said.map((part) => <span key={part}>{part}</span>)}
              {/* Always here: a region that arrives with its words is not read out. */}
              <span role="status" className={styles.saved}>
                {counted === null ? saved : undefined}
              </span>
            </div>
            {(counted === null ? standing.notes : besideCount)?.map((note) => (
              <div key={note} className={styles.note}>
                {note}
              </div>
            ))}
            {/* While something is wrong that is all there is to say: beside it the keys that
                save would read as part of it. */}
            {counted === null && <div className={styles.keys}>{hints}</div>}
          </div>
        </div>
      )}
      <div className={styles.end}>
        {total}
        <div className={styles.actions}>{children}</div>
      </div>
    </div>
  );
}
