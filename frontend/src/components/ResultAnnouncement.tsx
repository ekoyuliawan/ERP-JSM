import { hasOwnData } from '../lib/queryState';
import styles from './ResultAnnouncement.module.css';

interface ResultAnnouncementProps {
  query: {
    data: { total: number } | undefined;
    isError: boolean;
    isFetching: boolean;
    isPlaceholderData: boolean;
  };
  total: (total: number) => string;
  /** Said when there is no result, the same as the empty table says. */
  empty: string;
}

/**
 * Says to screen readers how many results a list has. Its region is on the page from the start and
 * is emptied while the list loads, so that the same number after another filter is heard again.
 */
export function ResultAnnouncement({ query, total, empty }: ResultAnnouncementProps) {
  const { data } = query;
  const settled = !query.isFetching && !query.isError && hasOwnData(query);
  return (
    <div role="status" data-result-count className={styles.hidden}>
      {settled && data !== undefined && (data.total === 0 ? empty : total(data.total))}
    </div>
  );
}
