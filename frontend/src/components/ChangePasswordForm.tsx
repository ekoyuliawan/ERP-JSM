import { Button, ConfigProvider, Flex, Form, Input, theme } from 'antd';
import idID from 'antd/locale/id_ID';
import { type ReactNode, useCallback } from 'react';
import type { UseFormReturn } from 'react-hook-form';

import { useChangePassword } from '../hooks/useAuth';
import { focusFirstError } from '../lib/errorFocus';
import { messages } from '../lib/messages';
import {
  changePasswordFields,
  changePasswordRequest,
  type ChangePasswordValues,
} from '../lib/passwordForm';
import { placeServerErrors } from '../lib/serverErrors';
import { FormField } from './FormField';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';

const text = messages.password;
const idPrefix = 'password';
const requirementsId = `${idPrefix}-requirements`;

/** AntD names the eye button from the locale alone, the same for every password input. */
function toggleLocale(field: string) {
  return { ...idID, global: { ...idID.global, show: text.show(field), hide: text.hide(field) } };
}

const inputs = [
  {
    name: 'current_password',
    label: text.current,
    autoComplete: 'current-password',
    locale: toggleLocale(text.currentToggle),
  },
  {
    name: 'new_password',
    label: text.new,
    autoComplete: 'new-password',
    locale: toggleLocale(text.newToggle),
  },
  {
    name: 'repeat_password',
    label: text.repeat,
    autoComplete: 'new-password',
    locale: toggleLocale(text.repeatToggle),
  },
] as const;

interface ChangePasswordFormProps {
  /** From useChangePasswordForm. */
  form: UseFormReturn<ChangePasswordValues>;
  onChanged: () => void;
  /** What stands beside the submit button, such as Batal. */
  secondaryAction: ReactNode;
}

/** The User's current password, the new one twice, and what a password has to be. */
export function ChangePasswordForm({ form, onChanged, secondaryAction }: ChangePasswordFormProps) {
  const { token } = theme.useToken();
  const change = useChangePassword();
  const { control, handleSubmit, setError, setFocus, getFieldState, trigger, formState } = form;
  const focusFirstField = useCallback(
    (element: HTMLElement | null) => {
      if (element !== null) {
        // A dialog is not yet in the document while React commits it.
        setTimeout(() => {
          setFocus('current_password');
        });
      }
    },
    [setFocus],
  );

  const save = async (values: ChangePasswordValues) => {
    try {
      await change.mutateAsync(changePasswordRequest(values));
      onChanged();
    } catch (error) {
      placeServerErrors(error, changePasswordFields, setError);
    }
  };
  const onSubmit = handleSubmit(save, (errors) => {
    focusFirstError(errors, changePasswordFields, setFocus);
  });

  return (
    <>
      <SaveErrors
        error={change.error}
        fields={changePasswordFields}
        conflictMessage={text.failed}
        failedMessage={text.failed}
      />
      <div ref={focusFirstField}>
        <Form
          layout="vertical"
          requiredMark={requiredMark}
          aria-label={text.title}
          onFinish={() => void onSubmit()}
          noValidate
        >
          {inputs.map(({ name, label, autoComplete, locale }) => {
            const id = `${idPrefix}-${name}`;
            const described = name === 'new_password';
            return (
              <FormField
                key={name}
                control={control}
                name={name}
                idPrefix={idPrefix}
                id={id}
                label={label}
                required
                extra={described ? <span id={requirementsId}>{text.requirements}</span> : undefined}
              >
                {(field, describedBy) => (
                  <ConfigProvider locale={locale}>
                    <Input.Password
                      {...field}
                      {...describedBy}
                      aria-describedby={
                        [described && requirementsId, describedBy['aria-describedby']]
                          .filter(Boolean)
                          .join(' ') || undefined
                      }
                      id={id}
                      autoComplete={autoComplete}
                      onChange={(event) => {
                        field.onChange(event);
                        // The repeat is judged against this: its complaint goes once it is met.
                        if (described && getFieldState('repeat_password').invalid) {
                          void trigger('repeat_password');
                        }
                      }}
                    />
                  </ConfigProvider>
                )}
              </FormField>
            );
          })}
          <Flex justify="end" gap={token.marginSM}>
            {secondaryAction}
            <Button
              type="primary"
              htmlType="submit"
              loading={change.isPending || formState.isSubmitting}
            >
              {text.submit}
            </Button>
          </Flex>
        </Form>
      </div>
    </>
  );
}
