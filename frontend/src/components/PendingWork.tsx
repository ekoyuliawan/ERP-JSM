import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { Link } from '@tanstack/react-router';
import { Spin, Typography } from 'antd';

import { usePendingWork } from '../hooks/usePendingWork';
import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatQuantity } from '../lib/money';
import styles from './Home.module.css';
import { HomeSection } from './HomeSection';
import { LoadFailed } from './LoadFailed';

const text = messages.home;

/** What waits to be done, one line for each kind that has any. */
export function PendingWork({ me }: { me: Me }) {
  const work = usePendingWork(me);
  // Also while loading again after a failure, so Coba lagi stays on screen.
  const failed = work.filter(
    ({ query }) => query.isError || (query.errorUpdateCount > 0 && query.data === undefined),
  );
  const waiting = work.filter(({ query }) => (query.data ?? 0) > 0);
  const loading = work.some(({ query }) => query.isPending && query.errorUpdateCount === 0);
  return (
    <HomeSection title={text.todo}>
      {failed.length > 0 && (
        <LoadFailed message={text.todoLoadFailed} retry={failed.map(({ query }) => query)} />
      )}
      {waiting.length > 0 && (
        <ul className={styles.work}>
          {waiting.map(({ title, note, to, query }) => (
            <li key={title}>
              <Link {...to} className={styles.task}>
                <span className={styles.count}>{formatQuantity(String(query.data))}</span>
                <span className={styles.what}>
                  <span className={styles.taskTitle}>{title}</span>
                  {note !== undefined && (
                    <>
                      {' '}
                      <span className={styles.note}>{note}</span>
                    </>
                  )}
                </span>
                <CaretRightIcon aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
      {loading && <Spin />}
      {!loading && failed.length === 0 && waiting.length === 0 && (
        <Typography.Paragraph type="secondary">{text.nothingToDo}</Typography.Paragraph>
      )}
    </HomeSection>
  );
}
