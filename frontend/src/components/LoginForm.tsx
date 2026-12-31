import { zodResolver } from '@hookform/resolvers/zod';
import { Alert, Button, Form, Input, theme } from 'antd';
import type { ReactNode } from 'react';
import { useForm } from 'react-hook-form';

import { InvalidCredentialsError } from '../hooks/useAuth';
import type { LoginRequest } from '../lib/api/client';
import { Controller } from '../lib/formController';
import { loginFormSchema } from '../lib/loginForm';
import { messages } from '../lib/messages';
import { DialogButtons } from './Dialog';
import { FailureMessage } from './FailureMessage';
import { requiredMark } from './RequiredMark';

interface LoginFormProps {
  /** Who is expected to sign in; nobody on the screen before there is a Session. */
  email?: string;
  submitLabel: string;
  pending: boolean;
  /** Why the last try failed. */
  error: Error | null;
  onSubmit: (credentials: LoginRequest) => void;
  /** Beside the submit button, which otherwise is as wide as the form. */
  secondaryAction?: ReactNode;
}

/** The email and Password a User signs in with, and why that failed. */
export function LoginForm({
  email = '',
  submitLabel,
  pending,
  error,
  onSubmit,
  secondaryAction,
}: LoginFormProps) {
  const { token } = theme.useToken();
  const { control, handleSubmit, formState } = useForm<LoginRequest>({
    resolver: zodResolver(loginFormSchema),
    defaultValues: { email, password: '' },
  });
  const submit = (
    <Button
      type="primary"
      htmlType="submit"
      block={secondaryAction === undefined}
      loading={pending || formState.isSubmitting}
    >
      {submitLabel}
    </Button>
  );

  return (
    <>
      {error !== null && (
        <FailureMessage failure={error}>
          <Alert
            type="error"
            showIcon
            style={{ marginBottom: token.marginMD }}
            title={
              error instanceof InvalidCredentialsError
                ? messages.auth.invalidCredentials
                : messages.auth.loginFailed
            }
          />
        </FailureMessage>
      )}
      <Form
        layout="vertical"
        requiredMark={requiredMark}
        onFinish={() => void handleSubmit(onSubmit)()}
        noValidate
      >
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
                // The one thing to do here, and the first isian of the page.
                autoFocus={email === ''}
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
        {secondaryAction === undefined ? (
          submit
        ) : (
          <DialogButtons>
            {secondaryAction}
            {submit}
          </DialogButtons>
        )}
      </Form>
    </>
  );
}
