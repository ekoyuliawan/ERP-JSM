import styles from './SheetParty.module.css';

/**
 * A captioned block of a document's sheet: who it is addressed to, with the name and what else
 * identifies them, or its notes, which have no name.
 */
export function SheetParty({
  label,
  name,
  lines = [],
}: {
  label: string;
  name?: string;
  lines?: readonly string[];
}) {
  return (
    <div className={styles.party}>
      <div className={styles.label}>{label}</div>
      {name !== undefined && <div className={styles.name}>{name}</div>}
      {lines.map((line) => (
        <div key={line}>{line}</div>
      ))}
    </div>
  );
}
