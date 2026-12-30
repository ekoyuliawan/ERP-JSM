import { useNavigate, useSearch } from '@tanstack/react-router';
import { Flex, theme, Typography } from 'antd';

import { LoginForm } from '../components/LoginForm';
import { SignInFrame } from '../components/SignInFrame';
import { useLogin } from '../hooks/useAuth';
import { messages } from '../lib/messages';

export function LoginPage() {
  const { token } = theme.useToken();
  const { redirect } = useSearch({ from: '/login' });
  const navigate = useNavigate();
  const login = useLogin();

  return (
    <SignInFrame title={messages.auth.title}>
      <LoginForm
        submitLabel={messages.auth.submit}
        pending={login.isPending}
        error={login.error}
        onSubmit={(credentials) => {
          login.mutate(credentials, {
            onSuccess: () => {
              void navigate({ href: redirect ?? '/' });
            },
          });
        }}
      />
      <Flex justify="center" style={{ marginTop: token.margin }}>
        <Typography.Text type="secondary">{messages.auth.forgotPassword}</Typography.Text>
      </Flex>
    </SignInFrame>
  );
}
