import { CopyIcon } from '@phosphor-icons/react/dist/csr/Copy';
import { useBlocker } from '@tanstack/react-router';
import { Button, Flex, Form, theme, Typography } from 'antd';
import { useState } from 'react';

import { useFocusOnMount } from '../hooks/useFocusOnMount';
import { useReturnFocus } from '../hooks/useReturnFocus';
import { messages } from '../lib/messages';
import { Dialog, DialogButtons } from './Dialog';
import { ReadValue } from './ReadValue';

const text = messages.temporaryPassword;

interface TemporaryPasswordDialogProps {
  name: string;
  email: string;
  password: string;
  /** Gets the focus back: what asked for the password, which its dialog outlived. */
  opener: HTMLElement | null;
  onClose: () => void;
}

/**
 * A Temporary Password, said this once (ADR 0020). Nothing but Selesai takes it off the screen:
 * not Escape, a click beside it, or leaving the page, and closing the tab asks first.
 */
export function TemporaryPasswordDialog({
  name,
  email,
  password,
  opener,
  onClose,
}: TemporaryPasswordDialogProps) {
  const { token } = theme.useToken();
  useReturnFocus(opener ?? undefined);
  useBlocker({ shouldBlockFn: () => true, enableBeforeUnload: true });
  const copyButton = useFocusOnMount();
  const [copy, setCopy] = useState<string>();

  const copyPassword = async () => {
    setCopy(undefined);
    try {
      // Missing outside https, where it then fails like a refusal.
      await navigator.clipboard.writeText(password);
      setCopy(text.copied);
    } catch {
      setCopy(text.copyFailed);
    }
  };

  const values = [
    { id: 'temporary-password-name', label: text.nameLabel, value: name },
    { id: 'temporary-password-email', label: text.emailLabel, value: email },
  ];
  return (
    <Dialog
      open
      title={text.title}
      closable={false}
      keyboard={false}
      mask={{ closable: false }}
      footer={null}
      destroyOnHidden
    >
      <p>{text.forUser}</p>
      <Form layout="vertical">
        {values.map(({ id, label, value }) => (
          <Form.Item key={id} label={label} htmlFor={id}>
            <ReadValue id={id}>{value}</ReadValue>
          </Form.Item>
        ))}
        <Form.Item label={text.passwordLabel} htmlFor="temporary-password" extra={text.onlyOnce}>
          <Flex gap={token.marginSM} align="center" wrap>
            <ReadValue id="temporary-password">
              <Typography.Text code style={{ fontSize: token.fontSizeHeading4 }}>
                {password}
              </Typography.Text>
            </ReadValue>
            <Button
              ref={copyButton}
              icon={<CopyIcon aria-hidden />}
              onClick={() => void copyPassword()}
            >
              {text.copy}
            </Button>
          </Flex>
        </Form.Item>
      </Form>
      {/* On the page from the start, so what arrives in it is read out. */}
      <div role="status">{copy}</div>
      <DialogButtons>
        <Button type="primary" onClick={onClose}>
          {text.done}
        </Button>
      </DialogButtons>
    </Dialog>
  );
}
