import { useId } from 'react';

import styles from './SheetWorkspace.module.css';

/** A figure with its name over it, in the strip or the bar of a page that is worked in. */
export function SheetFigure({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: 'success' | 'wrong' | undefined;
}) {
  const id = useId();
  return (
    <div role="group" aria-labelledby={id}>
      <dl className={styles.figure}>
        <dt id={id}>{label}</dt>
        <dd className={tone === undefined ? undefined : styles[tone]}>{value}</dd>
      </dl>
    </div>
  );
}
