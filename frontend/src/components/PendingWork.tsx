import { CaretDownIcon } from '@phosphor-icons/react/dist/csr/CaretDown';
import { CaretRightIcon } from '@phosphor-icons/react/dist/csr/CaretRight';
import { Link, useRouter } from '@tanstack/react-router';
import { Dropdown, Spin, Typography, theme } from 'antd';
import { Fragment, useId } from 'react';

import { usePendingWork, type WorkRow } from '../hooks/usePendingWork';
import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatQuantity } from '../lib/money';
import { menuOverflow } from '../theme';
import styles from './Home.module.css';
import { HomeSection } from './HomeSection';
import { LoadFailed } from './LoadFailed';

const text = messages.home;
const groups = [
  { group: 'mine', heading: text.working },
  { group: 'approval', heading: text.awaitingApproval },
  { group: 'posting', heading: text.awaitingPost },
  { group: 'tax', heading: text.tax },
] as const;

/** What waits to be done, one line for each kind that has any. */
export function PendingWork({ me }: { me: Me }) {
  const { rows, failed, loading } = usePendingWork(me);
  const { token } = theme.useToken();
  const id = useId();
  return (
    <HomeSection title={text.todo}>
      {failed.names.length > 0 && (
        <LoadFailed
          message={text.todoLoadFailed(failed.names)}
          retry={failed.queries}
          style={{ margin: token.margin }}
        />
      )}
      {groups.map(({ group, heading }) => {
        const lines = rows.filter((row) => row.group === group);
        if (lines.length === 0) {
          return null;
        }
        return (
          <Fragment key={group}>
            <h3 id={`${id}-${group}`} className={styles.workGroup}>
              {heading}
            </h3>
            <ul aria-labelledby={`${id}-${group}`} className={styles.work}>
              {lines.map((row) => (
                <li key={row.key}>
                  <Task row={row} />
                </li>
              ))}
            </ul>
          </Fragment>
        );
      })}
      {loading && <Spin className={styles.padded ?? ''} />}
      {!loading && failed.names.length === 0 && rows.length === 0 && (
        <Typography.Paragraph type="secondary" className={styles.padded ?? ''}>
          {text.nothingToDo}
        </Typography.Paragraph>
      )}
    </HomeSection>
  );
}

/**
 * A row opens the list that holds exactly what it counts. One that counts several kinds of
 * document opens a choice of their lists instead, each with its own count.
 */
function Task({ row: { title, Icon, count, parts } }: { row: WorkRow }) {
  const router = useRouter();
  const said = (
    <>
      <Icon aria-hidden />
      <span className={styles.taskTitle}>{title}</span>
      <span className={styles.count}>{formatQuantity(String(count))}</span>
    </>
  );
  const [only, ...others] = parts;
  if (only !== undefined && others.length === 0) {
    return (
      <Link {...only.to} className={styles.task}>
        {said}
        <CaretRightIcon aria-hidden />
      </Link>
    );
  }
  return (
    <Dropdown
      trigger={['click']}
      autoFocus
      autoAdjustOverflow={menuOverflow}
      menu={{
        items: parts.map((part) => ({
          key: part.label,
          label: (
            <Link {...part.to} tabIndex={-1}>
              {text.documentCount(part.label, part.count)}
            </Link>
          ),
          onClick: ({ domEvent }) => {
            // Enter on the item reaches no link; a click on the link has already gone there.
            if (domEvent.type === 'keydown') {
              domEvent.preventDefault();
              void router.navigate(part.to);
            }
          },
        })),
      }}
    >
      <button type="button" className={`${styles.task ?? ''} ${styles.choice ?? ''}`}>
        {said}
        <CaretDownIcon aria-hidden />
      </button>
    </Dropdown>
  );
}
