import { ListChecksIcon } from '@phosphor-icons/react/dist/csr/ListChecks';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { Link } from '@tanstack/react-router';
import { Spin, Typography, theme } from 'antd';
import { Fragment, useId } from 'react';

import { usePendingWork } from '../hooks/usePendingWork';
import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatQuantity } from '../lib/money';
import { pictureWeight } from '../theme';
import styles from './Home.module.css';
import { HomeSection } from './HomeSection';
import { LoadFailed } from './LoadFailed';

const text = messages.home;

const groups = [
  { group: 'posting', heading: text.awaitingPost },
  { group: 'tax', heading: text.tax },
] as const;

/** What waits to be done, one line for each kind that has any. */
export function PendingWork({ me }: { me: Me }) {
  const work = usePendingWork(me);
  const { token } = theme.useToken();
  const id = useId();
  // Also while loading again after a failure, so Coba lagi stays on screen.
  const failed = work.filter(
    ({ query }) => query.isError || (query.errorUpdateCount > 0 && query.data === undefined),
  );
  const waiting = work.filter(({ query }) => (query.data ?? 0) > 0);
  const loading = work.some(({ query }) => query.isPending && query.errorUpdateCount === 0);
  return (
    <HomeSection title={text.todo} Icon={ListChecksIcon}>
      {failed.length > 0 && (
        <LoadFailed
          message={text.todoLoadFailed(failed.map(({ name }) => name).join(', '))}
          retry={failed.map(({ query }) => query)}
          style={{ marginBottom: token.marginMD }}
        />
      )}
      {groups.map(({ group, heading }) => {
        const rows = waiting.filter((each) => each.group === group);
        if (rows.length === 0) {
          return null;
        }
        return (
          <Fragment key={group}>
            <h3 id={`${id}-${group}`} className={styles.workGroup}>
              {heading}
            </h3>
            <ul aria-labelledby={`${id}-${group}`} className={styles.work}>
              {rows.map(({ title, note, to, query, Icon }) => (
                <li key={title}>
                  <Link {...to} className={styles.task}>
                    <span className={styles.count}>{formatQuantity(String(query.data))}</span>
                    {Icon !== undefined && (
                      <Icon aria-hidden weight={pictureWeight} className={styles.taskIcon} />
                    )}
                    <span className={styles.what}>
                      <span className={styles.taskTitle}>{title}</span>
                      {note !== undefined && (
                        <>
                          {' '}
                          <span className={styles.note}>{note}</span>
                        </>
                      )}
                    </span>
                    <CaretRightIcon aria-hidden className={styles.caret} />
                  </Link>
                </li>
              ))}
            </ul>
          </Fragment>
        );
      })}
      {loading && <Spin />}
      {!loading && failed.length === 0 && waiting.length === 0 && (
        <Typography.Paragraph type="secondary">{text.nothingToDo}</Typography.Paragraph>
      )}
    </HomeSection>
  );
}
