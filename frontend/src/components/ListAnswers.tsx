import { Link } from '@tanstack/react-router';
import { Alert } from 'antd';

import { useFocusWhenShown } from '../hooks/useFocusWhenShown';
import type { BulkSubmitResult } from '../hooks/useBulkSubmit';
import { messages } from '../lib/messages';
import type { Destination } from '../lib/sourceDocuments';
import { submitFailureReason } from '../lib/submitFailure';
import styles from './ListAnswers.module.css';

const text = messages.documentList;

interface ListAnswersProps {
  /** Said while the server builds the file. */
  preparing: string | undefined;
  /** Why the last export failed. */
  exportFailed: string | undefined;
  /** Said while the chosen are submitted one by one. */
  submitting: string | undefined;
  /** How submitting the chosen went. */
  submitted: BulkSubmitResult | undefined;
  noun: string;
  detail: (id: string) => Destination;
  lineError: (line: number, message: string) => string;
  /** Asked as the result appears, whether it may take the focus. */
  mayFocus: () => boolean;
}

/** What the actions on a list answer, under its title. */
export function ListAnswers({
  preparing,
  exportFailed,
  submitting,
  submitted,
  noun,
  detail,
  lineError,
  mayFocus,
}: ListAnswersProps) {
  const result = useFocusWhenShown<HTMLDivElement>(submitted, mayFocus);
  const waiting = submitting ?? preparing;
  const done = submitted === undefined ? 0 : submitted.of - submitted.failures.length;
  return (
    <>
      {/* Its region is on the page from the start: one that arrives with its words is not read. */}
      <div role="status">
        {waiting !== undefined && (
          <Alert type="info" showIcon role="none" className={styles.answer ?? ''} title={waiting} />
        )}
      </div>
      {exportFailed !== undefined && (
        <Alert type="error" showIcon className={styles.answer ?? ''} title={exportFailed} />
      )}
      {submitted !== undefined && (
        <div ref={result} tabIndex={-1} className={styles.result}>
          <Alert
            type={submitted.failures.length === 0 ? 'success' : 'warning'}
            showIcon
            className={styles.answer ?? ''}
            title={
              <strong>
                {submitted.failures.length === 0
                  ? text.submittedAll(done, noun)
                  : text.submitted(done, submitted.of, noun)}
              </strong>
            }
            {...(submitted.failures.length > 0 && {
              description: (
                <ul className={styles.failures}>
                  {submitted.failures.map(({ id, code, error }) => (
                    <li key={id}>
                      {text.submitFailure(code, submitFailureReason(error, lineError))}{' '}
                      <Link {...detail(id)} aria-label={text.openFailed(code)}>
                        {text.open}
                      </Link>
                    </li>
                  ))}
                </ul>
              ),
            })}
          />
        </div>
      )}
    </>
  );
}
