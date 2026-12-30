import { Button, Flex, Modal, theme } from 'antd';
import type { ReactNode } from 'react';

import { useReturnFocus } from '../hooks/useReturnFocus';
import type { DocumentPage } from '../lib/sourceDocuments';
import { DocumentNumber } from './DocumentNumber';

/** Why a posted document cannot be voided yet, and the ways out. */
export interface VoidBlock {
  title: string;
  /** What stands in the way and what to do about it, one paragraph each. */
  help: readonly string[];
  /** The documents in the way, each opening where it is voided for whoever may open it. */
  documents: readonly { id: string; number: string; page: DocumentPage }[];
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
  help,
  documents,
  action,
  closeLabel,
  onClose,
}: VoidBlockedDialogProps) {
  useReturnFocus();
  const { token } = theme.useToken();
  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      {help.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      <ul>
        {documents.map(({ id, number, page }) => (
          <li key={id}>
            <DocumentNumber page={page}>{number}</DocumentNumber>
          </li>
        ))}
      </ul>
      <Flex justify="end" gap={token.marginSM}>
        <Button onClick={onClose}>{closeLabel}</Button>
        {action}
      </Flex>
    </Modal>
  );
}
