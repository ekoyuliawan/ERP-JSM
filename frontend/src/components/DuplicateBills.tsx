import type { APBill } from '../lib/api/client';
import { messages } from '../lib/messages';
import { documentPage, sourceDocuments } from '../lib/sourceDocuments';
import { DocumentNumber } from './DocumentNumber';
import styles from './DuplicateBills.module.css';

interface DuplicateBillsProps {
  duplicates: APBill['duplicates'];
  text: { duplicateItem: (code: string, status: string) => string };
  /** Under a field: no bullets, and a bill with a number is named by it alone. */
  compact?: boolean;
}

/** The Vendor's other bills of the same number, each a link for a User who may read it. */
export function DuplicateBills({ duplicates, text, compact = false }: DuplicateBillsProps) {
  return (
    <ul className={compact ? styles.compact : undefined}>
      {duplicates.map((other) => {
        const document = sourceDocuments[other.kind];
        // Named with its kind: each kind numbers its drafts from 1.
        const code =
          compact && other.number !== undefined
            ? other.number
            : `${document.label} ${other.number ?? other.draft_code}`;
        const said = text.duplicateItem(code, messages.documentStatus[other.status]);
        return (
          <li key={other.id}>
            <DocumentNumber page={documentPage(document, other.id)}>{said}</DocumentNumber>
          </li>
        );
      })}
    </ul>
  );
}
