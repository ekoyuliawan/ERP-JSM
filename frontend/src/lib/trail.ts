import type { DocumentTrail } from './api/client';
import type { messages } from './messages';

/**
 * The steps of a Document Trail that have happened, in order, each with when and who: created,
 * last changed, last returned to Draf, submitted, posted, voided.
 */
export function trailSteps(text: ReturnType<typeof messages.sourceDocument>, trail: DocumentTrail) {
  const updated = { label: text.updatedLabel, at: trail.updated_at, by: trail.updated_by };
  const returned = {
    label: text.returnedLabel,
    at: trail.returned_at,
    by: trail.returned_by,
    returning: true,
  };
  // A save made since the return stands after it.
  const savedSince =
    trail.returned_at !== undefined && Date.parse(trail.updated_at) > Date.parse(trail.returned_at);
  return [
    { label: text.createdLabel, at: trail.created_at, by: trail.created_by },
    ...(savedSince ? [returned, updated] : [updated, returned]),
    { label: text.submittedLabel, at: trail.submitted_at, by: trail.submitted_by },
    { label: text.postedLabel, at: trail.posted_at, by: trail.posted_by },
    { label: text.voidedLabel, at: trail.voided_at, by: trail.voided_by, voiding: true },
  ].flatMap(({ label, at, by, ...step }) =>
    at === undefined || by === undefined
      ? []
      : [{ label, at, by, voiding: 'voiding' in step, returning: 'returning' in step }],
  );
}
