import { createContext, type ReactNode, useContext, useId } from 'react';

import styles from './SideSection.module.css';

/** Set inside a SideGroup, whose parts are rows of one card rather than cards of their own. */
const GroupedContext = createContext(false);

/** One card of the column beside a document's sheet, named by its heading. */
export function SideSection({
  title,
  count,
  children,
  foot,
}: {
  title: string;
  /** Beside the heading, such as how many things there are to look at. */
  count?: ReactNode;
  children: ReactNode;
  /** Under a rule at the foot of the card. */
  foot?: ReactNode;
}) {
  const id = useId();
  const grouped = useContext(GroupedContext);
  const Heading = grouped ? 'h3' : 'h2';
  return (
    <section aria-labelledby={id} className={grouped ? styles.row : styles.card}>
      <div className={styles.head}>
        <Heading id={id} className={styles.title}>
          {title}
        </Heading>
        {count !== undefined && <span className={styles.count}>{count}</span>}
      </div>
      <div className={styles.body}>{children}</div>
      {foot !== undefined && foot !== false && <div className={styles.foot}>{foot}</div>}
    </section>
  );
}

/**
 * One card that holds several parts as rows, such as what a document is related to; it is not drawn
 * while every part of it has nothing to show.
 */
export function SideGroup({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={`${styles.card ?? ''} ${styles.group ?? ''}`}>
      <div className={styles.head}>
        <h2 id={id} className={styles.title}>
          {title}
        </h2>
      </div>
      <div className={styles.rows}>
        <GroupedContext value>{children}</GroupedContext>
      </div>
    </section>
  );
}

/** A card with no heading, for what stands on its own. */
export function SideCard({ children }: { children: ReactNode }) {
  return (
    <div className={styles.card}>
      <div className={styles.body}>{children}</div>
    </div>
  );
}

/** A figure at the foot of a card, its caption at the start and the amount at the end. */
export function SideNote({ children }: { children: ReactNode }) {
  return <div className={styles.note}>{children}</div>;
}
