import { Modal, type ModalProps } from 'antd';
import type { ReactNode } from 'react';

import { creditDialogWidth, dialogWidth, wideDialogWidth } from '../theme';
import styles from './Dialog.module.css';

type DialogProps = Omit<ModalProps, 'centered' | 'classNames' | 'width'> & {
  /** For a dialog that shows a table; `credit` for that of a Kredit Pelanggan, wider still. */
  wide?: boolean | 'credit';
};

function widthOf(wide: boolean | 'credit'): number {
  if (wide === 'credit') {
    return creditDialogWidth;
  }
  return wide ? wideDialogWidth : dialogWidth;
}

/**
 * The one look of a dialog (4B, #638): at most as tall as the window but for a margin, its title
 * and its buttons staying while what is between them scrolls.
 */
export function Dialog({ wide = false, ...modal }: DialogProps) {
  return (
    <Modal
      centered
      width={widthOf(wide)}
      classNames={{
        container: styles.container ?? '',
        header: styles.header ?? '',
        body: styles.body ?? '',
        footer: styles.band ?? '',
      }}
      {...modal}
    />
  );
}

/**
 * The buttons a dialog ends with: in a dialog a band that stays at its foot; elsewhere, such as
 * on the page that forces a new password, buttons at the end of their line.
 */
export function DialogButtons({ children }: { children: ReactNode }) {
  return <div className={styles.band}>{children}</div>;
}
