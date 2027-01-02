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

/** Beside a bill's or invoice's number on a row of a payment form. */
export function BillBeside({ vendorNumber, mark }: BillBesideProps) {
  return (
    <>
      {/* Not drawn empty: it would keep its room, and push the mark out of a narrow column. */}
      {vendorNumber !== undefined && (
        <span className={styles.other}>
          {/* Shown whole to the keyboard on its row, and no stop of its own in the grid. */}
          <CutText whole={vendorNumber} placement="topLeft" />
        </span>
      )}
      {mark !== undefined && (
        <Typography.Text type="warning" className={styles.mark ?? ''} title={mark}>
          <WarningIcon aria-hidden weight="fill" />
          <span className={styles.said}>{mark}</span>
        </Typography.Text>
      )}
    </>
  );
}
