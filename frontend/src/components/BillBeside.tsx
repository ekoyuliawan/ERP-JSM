import { WarningIcon } from '@phosphor-icons/react/dist/csr/Warning';
import { Typography } from 'antd';

import { CutText } from './CutText';
import styles from './LineDocumentCell.module.css';

interface BillBesideProps {
  /** The number on the Vendor's own paper, which a bill is matched by; cut first when narrow. */
  vendorNumber: string | undefined;
  /** That another payment names the bill too. */
  mark: string | undefined;
}

/** Beside a bill's number on a row of a payment form. */
export function BillBeside({ vendorNumber, mark }: BillBesideProps) {
  return (
    <>
      <span className={styles.other}>
        {vendorNumber !== undefined && <CutText whole={vendorNumber} focusable />}
      </span>
      {mark !== undefined && (
        <Typography.Text type="warning" className={styles.mark ?? ''} title={mark}>
          <WarningIcon aria-hidden weight="fill" />
          <span className={styles.said}>{mark}</span>
        </Typography.Text>
      )}
    </>
  );
}
