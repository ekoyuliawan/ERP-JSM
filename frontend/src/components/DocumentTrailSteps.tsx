import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { ProhibitIcon } from '@phosphor-icons/react/dist/csr/Prohibit';

import type { DocumentTrail } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import type { messages } from '../lib/messages';
import { type TrailEvent, trailSteps } from '../lib/trail';
import { SideSection } from './SideSection';
import { TrailSteps } from './TrailSteps';

type CycleText = ReturnType<typeof messages.sourceDocument>;

/**
 * The Document Trail beside a document's sheet: who created and last changed it, who returned it
 * to Draf and why, who submitted, posted and voided it and when, and the void date and reason.
 */
export function DocumentTrailSteps({
  text,
  trail,
  more,
}: {
  text: CycleText;
  trail: DocumentTrail;
  /** Steps only this kind of document has. */
  more?: readonly TrailEvent[] | undefined;
}) {
  const voidDetails = [
    trail.void_date === undefined
      ? undefined
      : `${text.voidDateLabel}: ${formatDate(trail.void_date)}`,
    trail.void_reason === undefined
      ? undefined
      : `${text.voidReasonShownLabel}: ${trail.void_reason}`,
  ].filter((detail) => detail !== undefined);
  const returnDetails =
    trail.return_reason === undefined
      ? []
      : [`${text.returnReasonShownLabel}: ${trail.return_reason}`];
  return (
    <SideSection title={text.trailTitle}>
      <TrailSteps
        steps={trailSteps(text, trail, more).map(({ label, at, by, voiding, returning }) => ({
          Icon: voiding ? ProhibitIcon : returning ? ArrowUUpLeftIcon : CheckCircleIcon,
          label,
          at,
          by: by.name,
          notes: returning ? returnDetails : voiding ? voidDetails : undefined,
        }))}
      />
    </SideSection>
  );
}
