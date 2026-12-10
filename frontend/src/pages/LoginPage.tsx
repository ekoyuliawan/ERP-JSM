import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Alert, Button, Card, Flex, Form, Input, Typography, theme } from 'antd';
import { Controller, useForm } from 'react-hook-form';

import { InvalidCredentialsError, useLogin } from '../hooks/useAuth';
import type { LoginRequest } from '../lib/api/client';
import { loginFormSchema } from '../lib/loginForm';
import { messages } from '../lib/messages';

const loginCardWidth = 380;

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
    <Flex justify="center" align="center" style={{ minHeight: '100vh' }}>
      <Card style={{ width: loginCardWidth }}>
        <Typography.Title level={3}>{messages.auth.title}</Typography.Title>
        {login.isError && (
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
        )}
        <Form layout="vertical" onFinish={() => void onSubmit()} noValidate>
          <Controller
            name="email"
            control={control}
            render={({ field, fieldState }) => (
              <Form.Item
                label={messages.auth.emailLabel}
                htmlFor="login-email"
                validateStatus={fieldState.error ? 'error' : ''}
                help={fieldState.error?.message}
              >
                <Input {...field} id="login-email" type="email" autoComplete="username" />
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
                validateStatus={fieldState.error ? 'error' : ''}
                help={fieldState.error?.message}
              >
                <Input.Password {...field} id="login-password" autoComplete="current-password" />
              </Form.Item>
            )}
          />
          <Button
            type="primary"
            htmlType="submit"
            block
            loading={login.isPending || formState.isSubmitting}
          >
            {messages.auth.submit}
          </Button>
        </Form>
      </Card>
    </Flex>
  );
}
