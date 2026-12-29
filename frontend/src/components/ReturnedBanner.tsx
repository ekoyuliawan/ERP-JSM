import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { Alert } from 'antd';

import type { DocumentTrail } from '../lib/api/client';
import { messages } from '../lib/messages';
import styles from './ReturnedBanner.module.css';

interface ReturnedBannerProps {
  trail: DocumentTrail;
  /** Across the whole width, under the head of a form. */
  banner?: boolean;
  style?: React.CSSProperties;
}

const text = messages.sourceDocument('');

/**
 * Who sent a Draf back, and why. The caller shows it on a Draf alone: the trail keeps the record
 * once the document is submitted again.
 */
export function ReturnedBanner({ trail, banner = false, style }: ReturnedBannerProps) {
  if (trail.returned_by === undefined) {
    return null;
  }
  return (
    <Alert
      type="warning"
      showIcon
      banner={banner}
      // Read where it stands, not announced over what takes the focus as the page opens.
      role="note"
      icon={<ArrowUUpLeftIcon aria-hidden />}
      {...(style !== undefined && { style })}
      title={
        <span className={styles.said}>
          <strong>{text.returnedBy(trail.returned_by.name)}</strong>
          {trail.return_reason !== undefined && ` ${trail.return_reason}`}
        </span>
      }
    />
  );
}
