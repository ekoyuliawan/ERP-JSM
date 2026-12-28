import { TrashIcon } from '@phosphor-icons/react/dist/csr/Trash';
import { UploadSimpleIcon } from '@phosphor-icons/react/dist/csr/UploadSimple';
import { Alert, Button, Flex, Form, theme, Typography, Upload } from 'antd';
import { useState } from 'react';

import { useActionFocus } from '../hooks/useActionFocus';
import { useRemoveCompanyLogo, useSaveCompanyLogo } from '../hooks/useCompanySettings';
import { PermissionDeniedError, ServerValidationError } from '../lib/api/errors';
import { companyLogoUrl, LOGO_HEIGHT, MAX_LOGO_BYTES } from '../lib/companyLogo';
import { messages } from '../lib/messages';
import { ConfirmButton } from './ConfirmButton';
import { FailureMessage } from './FailureMessage';
import { SuccessMessage } from './SuccessMessage';

const text = messages.companySettings;

/** A file never sent, a new one for each pick so the same refusal takes the focus again. */
class LogoTooLarge extends Error {}

interface CompanyLogoFieldProps {
  /** The version of the logo now in place; undefined while there is none. */
  version: string | undefined;
  /** Without company_settings.update the logo is only shown. */
  editable: boolean;
}

/**
 * The logo of the printed documents. It is saved as it is picked, apart from the form below and
 * its version.
 */
export function CompanyLogoField({ version, editable }: CompanyLogoFieldProps) {
  const { token } = theme.useToken();
  const save = useSaveCompanyLogo();
  const remove = useRemoveCompanyLogo();
  const [tooLarge, setTooLarge] = useState<Error>();
  const { sentFrom, mayFocus } = useActionFocus();

  const startOver = () => {
    setTooLarge(undefined);
    save.reset();
    remove.reset();
  };
  const upload = (file: File) => {
    startOver();
    sentFrom();
    if (file.size > MAX_LOGO_BYTES) {
      setTooLarge(new LogoTooLarge());
      return;
    }
    save.mutate(file);
  };

  const failure = tooLarge ?? save.error ?? remove.error;
  let done: string | undefined;
  if (save.isSuccess) {
    done = text.logoSaved;
  } else if (remove.isSuccess) {
    done = text.logoRemoved;
  }

  return (
    // A Form of its own only for its label: nothing here is submitted with the settings.
    <Form layout="vertical" component="div">
      {done !== undefined && <SuccessMessage message={done} />}
      {failure !== null && (
        <FailureMessage failure={failure} mayFocus={mayFocus}>
          <Alert
            type="error"
            showIcon
            title={failureText(failure, remove.error !== null)}
            style={{ marginBottom: token.marginMD }}
          />
        </FailureMessage>
      )}
      <Form.Item label={text.logoLabel} extra={editable ? text.logoHelp : undefined}>
        <Flex vertical align="start" gap={token.marginSM}>
          {version === undefined ? (
            <Typography.Text type="secondary">{text.logoEmpty}</Typography.Text>
          ) : (
            <img
              src={companyLogoUrl(version)}
              alt={text.logoAlt}
              style={{ height: LOGO_HEIGHT, maxWidth: '100%', objectFit: 'contain' }}
            />
          )}
          {editable && (
            <Flex wrap gap={token.marginXS}>
              <Upload
                accept="image/png,image/jpeg"
                showUploadList={false}
                disabled={save.isPending || remove.isPending}
                // Sent by the mutation below, not by AntD.
                beforeUpload={(file) => {
                  upload(file);
                  return false;
                }}
              >
                <Button
                  icon={<UploadSimpleIcon aria-hidden />}
                  loading={save.isPending}
                  disabled={remove.isPending}
                >
                  {version === undefined ? text.logoUpload : text.logoReplace}
                </Button>
              </Upload>
              {version !== undefined && (
                <ConfirmButton
                  danger
                  disabled={save.isPending}
                  title={text.logoRemoveQuestion}
                  description={text.logoRemoveHelp}
                  confirmLabel={text.logoRemoveConfirm}
                  cancelLabel={text.logoRemoveCancel}
                  onConfirm={async (button) => {
                    startOver();
                    sentFrom(button);
                    await remove.mutateAsync();
                  }}
                >
                  <TrashIcon aria-hidden /> {text.logoRemove}
                </ConfirmButton>
              )}
            </Flex>
          )}
        </Flex>
      </Form.Item>
    </Form>
  );
}

function failureText(failure: Error, removing: boolean): string {
  if (failure instanceof LogoTooLarge) {
    return text.logoTooLarge;
  }
  if (failure instanceof PermissionDeniedError) {
    return messages.noPermission;
  }
  if (removing) {
    return text.logoRemoveFailed;
  }
  const refused = failure instanceof ServerValidationError ? failure.fields[0]?.message : undefined;
  return refused === undefined ? text.logoSaveFailed : text.logoRefused(refused);
}
