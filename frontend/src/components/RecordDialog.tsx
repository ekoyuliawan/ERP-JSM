import { Button, Form, theme } from 'antd';
import type { ReactNode } from 'react';

import type { UnsavedChanges } from '../hooks/useUnsavedChanges';
import { DialogButtons } from './Dialog';
import { FormDialog } from './FormDialog';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';

interface RecordDialogProps {
  title: string;
  /** What the dialog records, and on how many. */
  intro: string;
  /** From useUnsavedChanges, told whether the input has changed. */
  unsaved: UnsavedChanges;
  onClose: () => void;
  onSubmit: () => void;
  pending: boolean;
  error: Error | null;
  /** The fields that show their own server errors. */
  fields: readonly string[];
  conflictMessage: string;
  failedMessage: string;
  submitLabel: string;
  cancelLabel: string;
  /** The inputs. */
  children: ReactNode;
}

/** A dialog that records something on the rows chosen: what it records, its inputs and Simpan. */
export function RecordDialog({
  title,
  intro,
  unsaved,
  onClose,
  onSubmit,
  pending,
  error,
  fields,
  conflictMessage,
  failedMessage,
  submitLabel,
  cancelLabel,
  children,
}: RecordDialogProps) {
  const { token } = theme.useToken();
  return (
    <FormDialog title={title} unsaved={unsaved} onClose={onClose}>
      {(close) => (
        <>
          <p style={{ color: token.colorTextSecondary }}>{intro}</p>
          <SaveErrors
            error={error}
            fields={fields}
            conflictMessage={conflictMessage}
            failedMessage={failedMessage}
          />
          <Form
            layout="vertical"
            requiredMark={requiredMark}
            aria-label={title}
            onFinish={onSubmit}
            noValidate
          >
            {children}
            <DialogButtons>
              <Button onClick={close}>{cancelLabel}</Button>
              <Button type="primary" htmlType="submit" loading={pending}>
                {submitLabel}
              </Button>
            </DialogButtons>
          </Form>
        </>
      )}
    </FormDialog>
  );
}
