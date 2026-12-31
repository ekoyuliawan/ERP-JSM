import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { InfoIcon } from '@phosphor-icons/react/dist/csr/Info';
import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import { Button, Spin, Typography } from 'antd';
import { Fragment, type ReactNode } from 'react';

import { formatDate, today } from '../lib/dates';
import { type LineChecks, goToLine } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import styles from './DocumentChecks.module.css';
import { SideSection } from './SideSection';

const text = messages.documentChecks;

/** How many line numbers are written before the rest is counted, once that saves at least two. */
const named = 6;

/** What a document's own kind adds to the card, such as what the server compared it with. */
export interface DocumentReview {
  /** Under the notes about the lines; `isMinor` marks one to know of rather than to look into. */
  notes: readonly {
    key: string;
    note: ReactNode;
    isMinor?: boolean;
    /** Read first, before the notes about the lines. */
    isUrgent?: boolean;
  }[];
  /** What was looked at and found in order. */
  passed: readonly string[];
  /** Set when the server could not be asked: asks again. */
  retry?: (() => void) | undefined;
  /** What is said while the server has not answered, so that no note does not read as none. */
  pending?: string | undefined;
}

export const noReview: DocumentReview = { notes: [], passed: [] };

interface DocumentNotesOf {
  /** The date the document is booked on. */
  date: string;
  lines: LineChecks;
  /** A company without Pusat Biaya leaves every line without one. */
  usesCostCenters: boolean;
  review?: DocumentReview;
}

/** Each thing the card says is odd, in the order it says it. */
export function documentNotes({
  date,
  lines,
  usesCostCenters,
  review = noReview,
}: DocumentNotesOf): DocumentReview['notes'] {
  // API dates start with their year and month.
  const oddDate = date.slice(0, 7) !== today().slice(0, 7);
  const found = [
    { label: text.zeroPrice, numbers: lines.zeroPrice ?? [] },
    { label: text.untaxed, numbers: lines.untaxed ?? [] },
    { label: text.uncentred, numbers: usesCostCenters ? (lines.uncentred ?? []) : [] },
    { label: text.ppnChanged, numbers: lines.ppnChanged ?? [] },
    { label: text.pph23Changed, numbers: lines.pph23Changed ?? [] },
    { label: text.pph23Individual, numbers: lines.pph23Individual ?? [] },
  ].filter(({ numbers }) => numbers.length > 0);
  const uncentredFee = usesCostCenters && lines.uncentredFee === true;
  return [
    ...review.notes.filter(({ isUrgent }) => isUrgent === true),
    ...(oddDate ? [{ key: 'date', note: text.oddDate(formatDate(date)) }] : []),
    ...found.map(({ label, numbers }) => ({
      key: label,
      note: <LineList label={label} numbers={numbers} />,
    })),
    ...(uncentredFee ? [{ key: 'fee', note: text.uncentredFee }] : []),
    ...review.notes.filter(({ isUrgent }) => isUrgent !== true),
  ];
}

/**
 * What is odd about a Diajukan document but not forbidden, for whoever is about to post it, and
 * what was found in order; it holds nothing back. Nothing while there is nothing to say.
 */
export function DocumentChecks(props: DocumentNotesOf) {
  const { review = noReview } = props;
  const notes = documentNotes(props);
  if (
    notes.length === 0 &&
    review.passed.length === 0 &&
    review.retry === undefined &&
    review.pending === undefined
  ) {
    return null;
  }
  return (
    // Read with the document, not announced as something that just went wrong.
    <SideSection
      title={text.title}
      count={notes.length === 0 ? undefined : text.count(notes.length)}
      foot={
        notes.length > 0 && (
          <p className={styles.foot}>
            <InfoIcon aria-hidden />
            {text.nonBlocking}
          </p>
        )
      }
    >
      <ul className={styles.list}>
        {notes.map(({ key, note, isMinor }) => (
          <li key={key} className={styles.note}>
            {isMinor === true ? (
              <InfoIcon aria-hidden weight="fill" className={styles.minor} />
            ) : (
              <WarningIcon aria-hidden weight="fill" className={styles.mark} />
            )}
            <span>{note}</span>
          </li>
        ))}
        {review.pending !== undefined && (
          <li className={styles.note}>
            <Spin size="small" />
            <Typography.Text type="secondary">{review.pending}</Typography.Text>
          </li>
        )}
        {review.retry !== undefined && (
          <li className={styles.note}>
            <WarningIcon aria-hidden weight="fill" className={styles.mark} />
            <span>
              {text.failed}{' '}
              <Button type="link" className={styles.line ?? ''} onClick={review.retry}>
                {text.retry}
              </Button>
            </span>
          </li>
        )}
        {review.passed.map((passed) => (
          <li key={passed} className={styles.note}>
            <CheckCircleIcon aria-hidden weight="fill" className={styles.passed} />
            <span>{passed}</span>
          </li>
        ))}
      </ul>
    </SideSection>
  );
}

/** "Harga satuan 0: baris 1, 3", each number a way to its line. */
export function LineList({ label, numbers }: { label: string; numbers: readonly number[] }) {
  const shown = numbers.length > named + 1 ? numbers.slice(0, named) : numbers;
  const rest = numbers.length - shown.length;
  return (
    <>
      {label}: {text.lines}{' '}
      {shown.map((no, index) => (
        <Fragment key={no}>
          {index > 0 && ', '}
          <Button
            type="link"
            className={styles.line ?? ''}
            aria-label={text.line(no)}
            onClick={() => {
              goToLine(no);
            }}
          >
            {no}
          </Button>
        </Fragment>
      ))}
      {rest > 0 && ` ${text.others(rest)}`}
    </>
  );
}
