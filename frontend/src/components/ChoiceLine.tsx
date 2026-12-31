import type { ReactNode } from 'react';

import styles from './ChoiceLine.module.css';

/**
 * Choices on one line where the card has room, wrapping where it hasn't; the one whose note is the
 * longest takes more of it, and comes last.
 */
export function ChoiceLine({ choices, longest }: { choices: ReactNode[]; longest: ReactNode }) {
  return (
    <div className={styles.line}>
      {choices.map((choice, index) => (
        <div key={index} className={styles.choice}>
          {choice}
        </div>
      ))}
      <div className={styles.longest}>{longest}</div>
    </div>
  );
}
