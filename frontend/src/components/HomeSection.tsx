import { Card } from 'antd';
import { type ReactNode, useId } from 'react';

import styles from './Home.module.css';

/** One part of Beranda on a card, named by its heading, with its way on beside it. */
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
      <Card
        size="small"
        title={
          <h2 id={id} className={styles.title}>
            {title}
          </h2>
        }
        extra={more}
        styles={{ body: { padding: 0 } }}
      >
        {children}
      </Card>
    </section>
  );
}

/** The wide column of what is owed, and the narrow one of what waits; under one another when narrow. */
export function HomeColumns({ wide, narrow }: { wide: ReactNode; narrow: ReactNode }) {
  return (
    <div className={styles.columns}>
      <div className={styles.column}>{wide}</div>
      <div className={styles.column}>{narrow}</div>
    </div>
  );
}
