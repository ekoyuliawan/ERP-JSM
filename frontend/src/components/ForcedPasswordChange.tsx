import { SignOutIcon } from '@phosphor-icons/react/dist/csr/SignOut';
import { Button, Typography } from 'antd';

import { useChangePasswordForm } from '../hooks/useChangePasswordForm';
import { useFocusFirstEmpty } from '../hooks/useFocusFirstEmpty';
import { useFocusMainOnLeave } from '../hooks/useFocusMainOnLeave';
import { messages } from '../lib/messages';
import { ChangePasswordForm } from './ChangePasswordForm';
import { SignInFrame } from './SignInFrame';

const text = messages.password;

/**
 * Stands in for the whole application while the User has a Temporary Password (ADR 0020): the
 * server refuses everything else until it is replaced.
 */
export function ForcedPasswordChange({ onLogout }: { onLogout: () => void }) {
  const form = useChangePasswordForm();
  useFocusMainOnLeave();
  useFocusFirstEmpty(form, ['current_password']);
  return (
    <SignInFrame title={text.title}>
      <Typography.Paragraph>{text.temporaryHelp}</Typography.Paragraph>
      <ChangePasswordForm
        form={form}
        // Once the password is changed, /me says so and the application takes over.
        onChanged={() => undefined}
        stacked
        secondaryAction={
          <Button icon={<SignOutIcon aria-hidden />} onClick={onLogout}>
            {messages.auth.logout}
          </Button>
        }
      />
    </SignInFrame>
  );
}
