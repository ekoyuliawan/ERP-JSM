import type { DocumentTrail } from './api/client';
import type { messages } from './messages';

/** A step only some kind of document has, such as the removal of a Jurnal Umum's mark. */
export interface TrailEvent {
  label: string;
  at: string;
  by: DocumentTrail['created_by'];
}

/**
 * The steps of a Document Trail that have happened, by their time, each with when and who: created,
 * last changed, last returned to Draf, submitted, approved, posted, voided. The server counts every step as a
 * change, so a last change at the moment of one is that step, and is not said twice: a voided
 * document would read as edited after its Posting. The steps of `more` are no changes the server
 * counts, so they hide no last change.
 */
export function trailSteps(
  text: ReturnType<typeof messages.sourceDocument>,
  trail: DocumentTrail,
  more: readonly TrailEvent[] = [],
) {
  const steps = [
    { label: text.returnedLabel, at: trail.returned_at, by: trail.returned_by, returning: true },
    { label: text.submittedLabel, at: trail.submitted_at, by: trail.submitted_by },
    { label: text.approvedLabel, at: trail.approved_at, by: trail.approved_by },
    { label: text.postedLabel, at: trail.posted_at, by: trail.posted_by },
    { label: text.voidedLabel, at: trail.voided_at, by: trail.voided_by, voiding: true },
  ];
  const changed = steps.every(({ at }) => at !== trail.updated_at)
    ? [{ label: text.updatedLabel, at: trail.updated_at, by: trail.updated_by }]
    : [];
  return [
    { label: text.createdLabel, at: trail.created_at, by: trail.created_by },
    ...changed,
    ...steps,
    ...more,
  ]
    .flatMap(({ label, at, by, ...step }) =>
      at === undefined || by === undefined
        ? []
        : [{ label, at, by, voiding: 'voiding' in step, returning: 'returning' in step }],
    )
    .sort((one, other) => Date.parse(one.at) - Date.parse(other.at));
}
