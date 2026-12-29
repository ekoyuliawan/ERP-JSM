import { Card, ConfigProvider } from 'antd';
import type { ReactNode } from 'react';

import styles from './CardColumns.module.css';
import formStyles from './DocumentFormPage.module.css';

/** The class of the form that lays out a page of cards, its bar at the foot. */
export const cardFormClass = formStyles.form ?? '';

/** The fields on their cards, and beside them what is not saved with them. */
export function CardColumns({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div className={formStyles.head}>
      <div className={styles.sections}>{children}</div>
      {/* Its buttons stay the User's own while the fields are locked. */}
      <div className={styles.aside}>
        <ConfigProvider componentDisabled={false}>{aside}</ConfigProvider>
      </div>
    </div>
  );
}

export function CardSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card>
      <h2 className={styles.heading}>{title}</h2>
      {children}
    </Card>
  );
}

/** Two short fields beside each other. */
export function FieldPair({ children }: { children: ReactNode }) {
  return <div className={styles.pair}>{children}</div>;
}
