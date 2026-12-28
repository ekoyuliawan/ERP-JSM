import { type ReactNode, useId } from 'react';

import styles from './SideSection.module.css';

/** One part of the column beside a document's sheet, named by its heading. */
export function SideSection({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className={styles.title}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** A figure that stands apart from the sections of the column, under a rule. */
export function SideNote({ children }: { children: ReactNode }) {
  return <div className={styles.note}>{children}</div>;
}
