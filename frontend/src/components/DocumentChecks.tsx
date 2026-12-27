import { Alert, Button, theme } from 'antd';
import { Fragment, useId } from 'react';

import { formatDate, today } from '../lib/dates';
import { type LineChecks, goToLine } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import styles from './DocumentChecks.module.css';

const text = messages.documentChecks;

/** How many line numbers are written before the rest is counted, once that saves at least two. */
const named = 6;

interface DocumentChecksProps {
  /** The date the document is booked on. */
  date: string;
  lines: LineChecks;
  /** A company without Pusat Biaya leaves every line without one. */
  usesCostCenters: boolean;
}

/**
 * What is odd about a Diajukan document but not forbidden, for whoever is about to post it; it
 * holds nothing back. Nothing while nothing is odd.
 */
export function DocumentChecks({ date, lines, usesCostCenters }: DocumentChecksProps) {
  const { token } = theme.useToken();
  const titleId = useId();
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
  if (!oddDate && !uncentredFee && found.length === 0) {
    return null;
  }
  return (
    // Read with the document, not announced as something that just went wrong.
    <Alert
      type="warning"
      showIcon
      role="region"
      aria-labelledby={titleId}
      style={{ marginBottom: token.marginMD }}
      title={<span id={titleId}>{text.title}</span>}
      description={
        <ul className={styles.list}>
          {oddDate && <li>{text.oddDate(formatDate(date))}</li>}
          {found.map(({ label, numbers }) => (
            <li key={label}>
              <LineList label={label} numbers={numbers} />
            </li>
          ))}
          {uncentredFee && <li>{text.uncentredFee}</li>}
        </ul>
      }
    />
  );
}

/** "Harga satuan 0: baris 1, 3", each number a way to its line. */
function LineList({ label, numbers }: { label: string; numbers: readonly number[] }) {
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
