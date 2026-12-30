import { type ReactNode, useId } from 'react';

import styles from './SheetWorkspace.module.css';

/** What a page that is worked in is filled in with, over its table. */
export function WorkStrip({ children }: { children: ReactNode }) {
  return <div className={styles.strip}>{children}</div>;
}

/** An isian of the strip under its label. */
export const stripFieldClass = styles.field ?? '';

/** Figures that belong together, named by one small heading. */
export function FigureGroup({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.group}>
      <h2 id={id} className={styles.groupTitle}>
        {title}
      </h2>
      {children}
    </section>
  );
}

/** Where the subject stands, beside the title of the page. */
export function TitleChip({ children }: { children: ReactNode }) {
  return <span className={styles.chip}>{children}</span>;
}

/** A date range whose label is long, which keeps room for Bulan ini and Bulan lalu. */
export function LongRange({ children }: { children: ReactNode }) {
  return <div className={styles.longRange}>{children}</div>;
}
