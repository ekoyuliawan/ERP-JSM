import type { ReactNode } from 'react';

import styles from './RequiredMark.module.css';

/** The asterisk after the name of an isian that has to be filled in. */
export function RequiredMark() {
  return <span aria-hidden data-required-mark="" className={styles.mark} />;
}

/** A Form's `requiredMark`: after the label, where AntD's own stands before it. */
export function requiredMark(label: ReactNode, { required }: { required: boolean }) {
  return (
    <>
      {label}
      {required && <RequiredMark />}
    </>
  );
}
