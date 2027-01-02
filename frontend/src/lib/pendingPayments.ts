/**
 * A bill, invoice or credit that another Diajukan document already names (#821, #825). It is
 * settled only once that one is posted, so the sum still reads as owed: whoever claims it again is
 * told, never refused.
 */
import { documentStanding } from './documentStatus';
import { messages } from './messages';
import { compareAmounts, formatAmount, sumAmounts } from './money';

const text = messages.documentChecks;

/** Another payment's part in one bill, as the server answers it. */
export interface PendingClaim {
  draft_code: string;
  approved: boolean;
  settled: string;
}

/** Whether what they settle and `own` together are more than is left of the bill. */
export function overpays(outstanding: string, pending: readonly PendingClaim[], own: string) {
  const all = sumAmounts([...pending.map(({ settled }) => settled), own]);
  return compareAmounts(all, outstanding) > 0;
}

/** What one kind of payment calls itself and what it pays. */
export interface ClaimWords {
  /** Before the other documents, where "Juga ada di" would not say what they are. */
  lead?: string;
  overOutstanding: string;
  overOutstandingOf: (outstanding: string) => string;
  over: (name: string) => string;
  alsoElsewhere: (name: string) => string;
}

/** "(Disetujui) sebesar 8.749.575,00", after the payment's code. */
export function claimRest(claim: PendingClaim, minorUnit: number): string {
  const { name } = documentStanding({
    status: 'SUBMITTED',
    approval: claim.approved ? 'APPROVED' : undefined,
  });
  return text.claimRest(name, formatAmount(claim.settled, minorUnit));
}

/** What the row of a document says beside its number; nothing while no other payment names it. */
export function pendingMark(
  pending: readonly PendingClaim[],
  many: (count: number) => string = text.alsoInMany,
): string | undefined {
  const [first] = pending;
  if (first === undefined) {
    return undefined;
  }
  return pending.length === 1 ? text.alsoInOne(first.draft_code) : many(pending.length);
}

/** What is said under a checked row, where `own` is what the row would settle. */
export function pendingWarning(
  pending: readonly PendingClaim[],
  outstanding: string,
  own: string,
  minorUnit: number,
  words: ClaimWords,
): string | null {
  if (pending.length === 0) {
    return null;
  }
  const claims = pending.map((claim) => `${claim.draft_code} ${claimRest(claim, minorUnit)}`);
  const known = `${words.lead ?? text.alsoInLead} ${claims.join(` ${text.and} `)}.`;
  return overpays(outstanding, pending, own) ? `${known} ${words.overOutstanding}` : known;
}
