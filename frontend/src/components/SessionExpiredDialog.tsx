import { Button, Typography } from 'antd';
import { useState } from 'react';

import { useSignInAgain } from '../hooks/useAuth';
import { useChangePasswordForm } from '../hooks/useChangePasswordForm';
import { useDialogFocus } from '../hooks/useDialogFocus';
import { useReturnFocus } from '../hooks/useReturnFocus';
import { useSignOut } from '../hooks/useSignOut';
import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { ChangePasswordForm } from './ChangePasswordForm';
import { Dialog } from './Dialog';
import { LoginForm } from './LoginForm';

const text = messages.sessionExpired;

interface SessionExpiredDialogProps {
  /** Whose Session ended, then who has signed in. */
  me: Me;
  onSignedIn: (other: boolean) => void;
}

/**
 * Has the User sign in again over the screen they are on, which stays as it is: what was typed is
 * kept in memory only, never written to the browser. There is no closing it, for nothing behind it
 * can be saved until then.
 */
export function SessionExpiredDialog({ me, onSignedIn }: SessionExpiredDialogProps) {
  useReturnFocus();
  // Who the input belongs to, as of when the Session ended: /me read again may name someone who
  // signed in from another tab.
  const [ended] = useState(me);
  const { signIn, resume } = useSignInAgain(ended.id, onSignedIn);
  const signOut = useSignOut({ sessionEnded: true });
  const change = useChangePasswordForm();
  const temporary = me.id === ended.id && me.must_change_password;
  // Over the email, which is filled in and has the focus first.
  const focusPassword = useDialogFocus('input[type="password"]', { over: true });
  const leave = <Button onClick={signOut}>{messages.auth.logout}</Button>;
  return (
    <Dialog
      open
      title={temporary ? messages.password.title : text.title}
      closable={false}
      keyboard={false}
      mask={{ closable: false }}
      footer={null}
      destroyOnHidden
    >
      {/* Keyed: the second step takes the focus as the first did. */}
      <div key={temporary ? 'change' : 'sign-in'} ref={focusPassword}>
        <Typography.Paragraph>
          {temporary
            ? `${messages.password.temporaryHelp} ${text.kept}`
            : `${text.body} ${text.otherUser}`}
        </Typography.Paragraph>
        {temporary ? (
          <ChangePasswordForm form={change} onChanged={resume} secondaryAction={leave} />
        ) : (
          <LoginForm
            email={ended.email}
            submitLabel={text.submit}
            pending={signIn.isPending}
            error={signIn.error}
            onSubmit={(credentials) => {
              signIn.mutate(credentials);
            }}
            secondaryAction={leave}
          />
        )}
      </div>
    </Dialog>
  );
}
