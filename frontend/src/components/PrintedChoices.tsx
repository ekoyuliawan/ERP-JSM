import styles from './ReportPage.module.css';

/**
 * On paper only: what the page is narrowed by, such as its period, which the isian that say it on
 * the screen stay behind without.
 */
export function PrintedChoices({ choices }: { choices: readonly (string | false | undefined)[] }) {
  const chosen = choices.filter((choice) => typeof choice === 'string' && choice !== '');
  return chosen.length > 0 && <p className={styles.printed}>{chosen.join(' · ')}</p>;
}
