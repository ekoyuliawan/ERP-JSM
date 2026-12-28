import { type ReactNode, useId } from 'react';

import styles from './Home.module.css';

/** One part of Beranda, named by its heading, with its way to the whole list beside it. */
export function HomeSection({
  title,
  more,
  children,
}: {
  title: string;
  more?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.section}>
      <div className={styles.heading}>
        <h2 id={id} className={styles.title}>
          {title}
        </h2>
        {more}
      </div>
      {children}
    </section>
  );
}

/** The parts of Beranda on paper, beside one another where there is room. */
export function HomeParts({ children }: { children: ReactNode }) {
  return <div className={styles.parts}>{children}</div>;
}
