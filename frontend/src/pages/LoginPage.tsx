import { SignInIcon } from '@phosphor-icons/react/dist/csr/SignIn';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Alert, Button, Flex, Form, Input, theme, Typography } from 'antd';
import { Controller, useForm } from 'react-hook-form';

import { FailureMessage } from '../components/FailureMessage';
import { SignInFrame } from '../components/SignInFrame';
import { InvalidCredentialsError, useLogin } from '../hooks/useAuth';
import type { LoginRequest } from '../lib/api/client';
import { loginFormSchema } from '../lib/loginForm';
import { messages } from '../lib/messages';

export function LoginPage() {
  const { token } = theme.useToken();
  const { redirect } = useSearch({ from: '/login' });
  const navigate = useNavigate();
  const login = useLogin();
  const { control, handleSubmit, formState } = useForm<LoginRequest>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = handleSubmit((credentials) => {
    login.mutate(credentials, {
      onSuccess: () => {
        void navigate({ href: redirect ?? '/' });
      },
    });
  });

  return (
    <SignInFrame title={messages.auth.title}>
      {login.isError && (
        <FailureMessage failure={login.error}>
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: token.marginMD }}
            title={
              login.error instanceof InvalidCredentialsError
                ? messages.auth.invalidCredentials
                : messages.auth.loginFailed
            }
          />
        </FailureMessage>
      )}
      <Form layout="vertical" onFinish={() => void onSubmit()} noValidate>
        <Controller
          name="email"
          control={control}
          render={({ field, fieldState }) => (
            <Form.Item
              label={messages.auth.emailLabel}
              htmlFor="login-email"
              required
              validateStatus={fieldState.error ? 'error' : ''}
              help={fieldState.error?.message}
            >
              <Input
                {...field}
                id="login-email"
                type="email"
                autoComplete="username"
                required
                aria-invalid={fieldState.invalid}
              />
            </Form.Item>
          )}
        />
        <Controller
          name="password"
          control={control}
          render={({ field, fieldState }) => (
            <Form.Item
              label={messages.auth.passwordLabel}
              htmlFor="login-password"
              required
              validateStatus={fieldState.error ? 'error' : ''}
              help={fieldState.error?.message}
            >
              <Input.Password
                {...field}
                id="login-password"
                autoComplete="current-password"
                required
                aria-invalid={fieldState.invalid}
              />
            </Form.Item>
          )}
        />
        <Button
          type="primary"
          icon={<SignInIcon aria-hidden />}
          htmlType="submit"
          block
          loading={login.isPending || formState.isSubmitting}
        >
          {messages.auth.submit}
        </Button>
      </Form>
      <Flex justify="center" style={{ marginTop: token.margin }}>
        <Typography.Text type="secondary">{messages.auth.forgotPassword}</Typography.Text>
      </Flex>
    </SignInFrame>
  );
}
