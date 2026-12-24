import { Button, Flex, Modal, theme } from 'antd';
import type { ReactNode } from 'react';

import { useReturnFocus } from '../hooks/useReturnFocus';

/** Why a posted document cannot be voided yet, and the ways out. */
export interface VoidBlock {
  title: string;
  content: ReactNode;
  /** A way out the User may take from here. */
  action?: ReactNode;
}

interface VoidBlockedDialogProps extends VoidBlock {
  closeLabel: string;
  onClose: () => void;
}

/** Takes the place of the Void dialog while a void would only be refused. */
export function VoidBlockedDialog({
  title,
  content,
  action,
  closeLabel,
  onClose,
}: VoidBlockedDialogProps) {
  useReturnFocus();
  const { token } = theme.useToken();
  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      {content}
      <Flex justify="end" gap={token.marginSM}>
        <Button onClick={onClose}>{closeLabel}</Button>
        {action}
      </Flex>
    </Modal>
  );
}
