import { Fragment } from 'react';

import type { DocumentPage } from '../lib/sourceDocuments';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { claimRest, type ClaimWords, overpays, type PendingClaim } from '../lib/pendingPayments';
import type { DocumentReview } from './DocumentChecks';
import styles from './DocumentChecks.module.css';
import { DocumentNumber } from './DocumentNumber';

const text = messages.documentChecks;

/** What a document claims (a bill, an invoice, a credit), and the other Diajukan ones that do too. */
export interface ClaimedBill {
  key: string;
  /** How the bill is named on its line. */
  name: string;
  /** What is left of it; absent once the payment is posted. */
  outstanding: string | undefined;
  /** What this payment settles of it. */
  settled: string;
  pending: readonly (PendingClaim & { page: DocumentPage })[];
}

/**
 * One note per bill another Diajukan payment names: read first where the payments together would
 * pay more than is owed, one to know of where there is still room.
 */
export function pendingNotes(
  bills: readonly ClaimedBill[],
  minorUnit: number,
  words: ClaimWords,
): DocumentReview['notes'] {
  return bills.flatMap(({ key, name, outstanding, settled, pending }) => {
    if (outstanding === undefined || pending.length === 0) {
      return [];
    }
    const over = overpays(outstanding, pending, settled);
    return [
      {
        key: `pending-${key}`,
        isUrgent: over,
        isMinor: !over,
        note: (
          <>
            {over ? words.over(name) : words.alsoElsewhere(name)}
            <span className={styles.detail}>
              {words.lead ?? text.alsoInLead}{' '}
              {pending.map((claim, index) => (
                <Fragment key={claim.draft_code}>
                  {index > 0 && ` ${text.and} `}
                  <DocumentNumber page={claim.page}>{claim.draft_code}</DocumentNumber>{' '}
                  {claimRest(claim, minorUnit)}
                </Fragment>
              ))}
              .{over && ` ${words.overOutstandingOf(formatAmount(outstanding, minorUnit))}`}
            </span>
          </>
        ),
      },
    ];
  });
}
