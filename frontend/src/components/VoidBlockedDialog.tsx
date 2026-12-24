import { Link } from '@tanstack/react-router';
import { Button, Flex, Modal, theme } from 'antd';
import type { ReactNode } from 'react';

import { useReturnFocus } from '../hooks/useReturnFocus';
import type { Destination } from '../lib/sourceDocuments';

/** Why a posted document cannot be voided yet, and the ways out. */
export interface VoidBlock {
  title: string;
  /** What stands in the way and what to do about it, one paragraph each. */
  help: readonly string[];
  /** The documents in the way, each a link to where it is voided. */
  documents: readonly { id: string; number: string; link: Destination }[];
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
        {documents.map(({ id, number, link }) => (
          <li key={id}>
            <Link {...link}>{number}</Link>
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
