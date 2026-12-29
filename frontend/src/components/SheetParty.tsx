import type { BilledCustomer } from '../lib/api/client';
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

/** What a document says in words, at the foot of its sheet; nothing while it says nothing. */
export function SheetNotes({ label, notes }: { label: string; notes: string | undefined }) {
  return notes === undefined ? null : <SheetParty label={label} lines={[notes]} />;
}

/** The Customer as billed, which a submitted sales document froze; nothing before that. */
export function BilledCustomerParty({
  billed,
  text,
}: {
  billed: BilledCustomer | undefined;
  text: { billedCustomerLabel: string; billedNpwpLabel: string; billedNitkuLabel: string };
}) {
  if (billed === undefined) {
    return null;
  }
  return (
    <SheetParty
      label={text.billedCustomerLabel}
      name={billed.name}
      lines={[
        billed.billing_address,
        ...(billed.npwp === undefined ? [] : [`${text.billedNpwpLabel} ${billed.npwp}`]),
        ...(billed.nitku === undefined ? [] : [`${text.billedNitkuLabel} ${billed.nitku}`]),
      ]}
    />
  );
}
