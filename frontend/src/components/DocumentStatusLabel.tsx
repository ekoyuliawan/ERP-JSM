import { ArrowCircleUpIcon } from '@phosphor-icons/react/dist/csr/ArrowCircleUp';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { CircleDashedIcon } from '@phosphor-icons/react/dist/csr/CircleDashed';
import { ProhibitIcon } from '@phosphor-icons/react/dist/csr/Prohibit';

import type { DocumentStatus } from '../lib/api/client';
import { messages } from '../lib/messages';
import styles from './DocumentStatusLabel.module.css';

const looks = {
  DRAFT: { Icon: CircleDashedIcon, tone: styles.draft },
  SUBMITTED: { Icon: ArrowCircleUpIcon, tone: styles.submitted },
  POSTED: { Icon: CheckCircleIcon, tone: styles.posted },
  VOIDED: { Icon: ProhibitIcon, tone: styles.voided },
} satisfies Record<DocumentStatus, object>;

/** A document's Document Status: an icon and its name, the same for every kind of document. */
export function DocumentStatusLabel({ status }: { status: DocumentStatus }) {
  const { Icon, tone } = looks[status];
  return (
    <span className={`${styles.status ?? ''} ${tone ?? ''}`} data-status={status}>
      <Icon aria-hidden className={styles.icon} />
      {messages.documentStatus[status]}
    </span>
  );
}
