import { Button, Modal, Typography } from 'antd';
import { useCallback } from 'react';

import { useSignInAgain } from '../hooks/useAuth';
import { useReturnFocus } from '../hooks/useReturnFocus';
import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { LoginForm } from './LoginForm';

const text = messages.sessionExpired;

interface SessionExpiredDialogProps {
  /** Whose Session ended. */
  me: Me;
  onSignedIn: (other: boolean) => void;
  onLogout: () => void;
}

/**
 * Has the User sign in again over the screen they are on, which stays as it is: what was typed is
 * kept in memory only, never written to the browser. There is no closing it, for nothing behind it
 * can be saved until then.
 */
export function SessionExpiredDialog({ me, onSignedIn, onLogout }: SessionExpiredDialogProps) {
  useReturnFocus();
  const signIn = useSignInAgain(me.id, onSignedIn);
  const focusPassword = useCallback((body: HTMLDivElement | null) => {
    if (body === null) {
      return;
    }
    // The dialog is not yet in the document while React commits it.
    const due = setTimeout(() => {
      body.querySelector<HTMLElement>('input[type="password"]')?.focus();
    });
    return () => {
      clearTimeout(due);
    };
  }, []);
  return (
    <Modal
      open
      title={text.title}
      closable={false}
      keyboard={false}
      mask={{ closable: false }}
      footer={null}
      destroyOnHidden
    >
      <div ref={focusPassword}>
        <Typography.Paragraph>
          {text.body} {text.otherUser}
        </Typography.Paragraph>
        <LoginForm
          email={me.email}
          submitLabel={text.submit}
          pending={signIn.isPending}
          error={signIn.error}
          onSubmit={(credentials) => {
            signIn.mutate(credentials);
          }}
          secondaryAction={<Button onClick={onLogout}>{messages.auth.logout}</Button>}
        />
      </div>
    </Modal>
  );
}
