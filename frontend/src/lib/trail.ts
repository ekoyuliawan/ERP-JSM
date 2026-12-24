import type { DocumentTrail } from './api/client';
import type { messages } from './messages';

/**
 * The steps of a Document Trail that have happened, in order, each with when and who: created,
 * last changed, submitted, posted, voided.
 */
export function trailSteps(text: ReturnType<typeof messages.sourceDocument>, trail: DocumentTrail) {
  return [
    { label: text.createdLabel, at: trail.created_at, by: trail.created_by, voiding: false },
    { label: text.updatedLabel, at: trail.updated_at, by: trail.updated_by, voiding: false },
    { label: text.submittedLabel, at: trail.submitted_at, by: trail.submitted_by, voiding: false },
    { label: text.postedLabel, at: trail.posted_at, by: trail.posted_by, voiding: false },
    { label: text.voidedLabel, at: trail.voided_at, by: trail.voided_by, voiding: true },
  ].flatMap(({ label, at, by, voiding }) =>
    at === undefined || by === undefined ? [] : [{ label, at, by, voiding }],
  );
}
