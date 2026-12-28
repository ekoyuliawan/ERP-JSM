import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ClockCounterClockwise';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { ProhibitIcon } from '@phosphor-icons/react/dist/csr/Prohibit';

import type { DocumentTrail } from '../lib/api/client';
import { formatDate, formatDateTime } from '../lib/dates';
import type { messages } from '../lib/messages';
import { trailSteps } from '../lib/trail';
import styles from './DocumentTrailSteps.module.css';
import { SideSection } from './SideSection';

type CycleText = ReturnType<typeof messages.sourceDocument>;

/**
 * The Document Trail beside a document's sheet: who created and last changed it, who submitted,
 * posted and voided it and when, and the void date and reason.
 */
export function DocumentTrailSteps({ text, trail }: { text: CycleText; trail: DocumentTrail }) {
  const voidDetails = [
    trail.void_date === undefined
      ? undefined
      : `${text.voidDateLabel}: ${formatDate(trail.void_date)}`,
    trail.void_reason === undefined
      ? undefined
      : `${text.voidReasonShownLabel}: ${trail.void_reason}`,
  ];
  return (
    <SideSection title={text.trailTitle} Icon={ClockCounterClockwiseIcon}>
      <ol className={styles.steps}>
        {trailSteps(text, trail).map(({ label, at, by, voiding }) => {
          const Icon = voiding ? ProhibitIcon : CheckCircleIcon;
          return (
            <li key={label} className={styles.step}>
              <Icon aria-hidden className={styles.icon} />
              <strong>{label}</strong>
              <div className={styles.detail}>{formatDateTime(at)}</div>
              <div className={styles.detail}>{by.name}</div>
              {voiding &&
                voidDetails.map(
                  (detail) =>
                    detail !== undefined && (
                      <div key={detail} className={styles.detail}>
                        {detail}
                      </div>
                    ),
                )}
            </li>
          );
        })}
      </ol>
    </SideSection>
  );
}
