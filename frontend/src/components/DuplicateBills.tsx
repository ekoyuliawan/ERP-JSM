import { Link } from '@tanstack/react-router';

import { useMe } from '../hooks/useAuth';
import type { APBill } from '../lib/api/client';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import { documentPermission, sourceDocuments } from '../lib/sourceDocuments';
import styles from './DuplicateBills.module.css';

interface DuplicateBillsProps {
  duplicates: APBill['duplicates'];
  text: { duplicateItem: (code: string, status: string) => string };
  /** Under a field: no bullets, and a bill with a number is named by it alone. */
  compact?: boolean;
}

/** The Vendor's other bills of the same number, each a link for a User who may read it. */
export function DuplicateBills({ duplicates, text, compact = false }: DuplicateBillsProps) {
  const me = useMe();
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
        const readable =
          me.data !== undefined && can(me.data, documentPermission(document, 'read'));
        return (
          <li key={other.id}>
            {readable ? <Link {...document.routes.detail(other.id)}>{said}</Link> : said}
          </li>
        );
      })}
    </ul>
  );
}
