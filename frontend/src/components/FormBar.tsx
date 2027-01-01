import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleDashedIcon } from '@phosphor-icons/react/dist/csr/CircleDashed';
import { WarningCircleIcon } from '@phosphor-icons/react/dist/csr/WarningCircle';
import { Button, Tooltip, Typography } from 'antd';
import { type ReactNode, useId } from 'react';

import { useCutText } from '../hooks/useCutText';
import { useSettled } from '../hooks/useSettled';
import { useStickyFoot } from '../hooks/useStickyHead';
import { messages } from '../lib/messages';
import styles from './FormBar.module.css';

const text = messages.documentForm;

/**
 * One line of how a form stands. What the room cuts short, and the `rest` that stands on no line,
 * is whole on hover and focus, and is read with the way to it.
 */
function Line({
  shown,
  rest = [],
  className,
}: {
  shown: readonly string[];
  rest?: readonly string[];
  className: string | undefined;
}) {
  const { ref, cut } = useCutText(shown.join(' '));
  const shownId = useId();
  const restId = useId();
  const opens = rest.length > 0 || cut;
  return (
    <Tooltip
      trigger={['hover', 'focus']}
      title={opens ? [...shown, ...rest].map((each) => <div key={each}>{each}</div>) : null}
    >
      <div className={className}>
        <span ref={ref} id={shownId} className={styles.lineText}>
          {shown.map((each) => (
            <span key={each}>{each}</span>
          ))}
        </span>
        {opens && (
          <Button
            type="link"
            size="small"
            className={styles.others ?? ''}
            aria-describedby={rest.length > 0 ? restId : shownId}
          >
            {rest.length === 0
              ? text.wholeNote
              : shown.length > 0
                ? text.moreNotes(rest.length)
                : text.warningCount(rest.length)}
          </Button>
        )}
        {/* What is on the line is there to be read; the others only for who asks for them. */}
        {rest.length > 0 && (
          <span id={restId} hidden>
            {rest.join('. ')}
          </span>
        )}
      </div>
    </Tooltip>
  );
}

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
  /** The first line, what is still to be filled in, or that the document is ready, first. */
  said: readonly string[];
  /** Under it, the first of them and how many more, such as a tax that differs. */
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
  // The line under it is cut to the room there is, so it does not count.
  const isBrief = standing?.said.every((part) => part.length <= briefLength) === true;
  const [first, ...rest] = (counted === null ? standing?.notes : besideCount) ?? [];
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
              {counted === null && <Line shown={standing.said} className={styles.line} />}
            </div>
            {/* Always here, so the bar is as high with a warning as without one. */}
            <div className={styles.under}>
              {/* Always here: a region that arrives with its words is not read out. */}
              <span role="status" className={styles.saved} title={saved}>
                {counted === null ? saved : undefined}
              </span>
              {first !== undefined ? (
                // Beside what is said of a save there is no room for its words, only their count.
                <Line
                  shown={counted === null && saved !== undefined ? [] : [first]}
                  rest={counted === null && saved !== undefined ? [first, ...rest] : rest}
                  className={styles.note}
                />
              ) : (
                // While something is wrong that is all there is to say: beside it the keys that
                // save would read as part of it.
                counted === null &&
                saved === undefined && <div className={styles.keys}>{hints}</div>
              )}
            </div>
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
