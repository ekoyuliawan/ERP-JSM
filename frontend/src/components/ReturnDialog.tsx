import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Form, theme } from 'antd';
import { useForm } from 'react-hook-form';

import { useActionFocus } from '../hooks/useActionFocus';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { messages } from '../lib/messages';
import { type ReturnValues, returnFields, returnSchema } from '../lib/returnForm';
import { placeServerErrors } from '../lib/serverErrors';
import { DialogButtons } from './Dialog';
import { FormDialog } from './FormDialog';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';

const text = messages.returnForm;

interface ReturnDialogProps {
  /** Names the dialog, e.g. "Kembalikan DRAFT-0012 ke Draf". */
  title: string;
  /** Who will read the reason, or that one's own may be left unsaid. */
  help: string;
  /** Said under the reason. */
  note: string;
  /** Marks the reason as needed: the one returning is not the submitter. The server decides. */
  required: boolean;
  confirmLabel: string;
  cancelLabel: string;
  conflictMessage: string;
  failedMessage: string;
  /** Returns the document; the dialog closes once it resolves and shows why if it rejects. */
  onReturn: (values: ReturnValues) => Promise<unknown>;
  pending: boolean;
  error: Error | null;
  onClose: () => void;
}

/** Asks why a Diajukan document is returned to Draf, then returns it. */
export function ReturnDialog({
  title,
  help,
  note,
  required,
  confirmLabel,
  cancelLabel,
  conflictMessage,
  failedMessage,
  onReturn,
  pending,
  error,
  onClose,
}: ReturnDialogProps) {
  const { token } = theme.useToken();
  const { control, handleSubmit, setError, formState } = useForm<ReturnValues>({
    resolver: zodResolver(returnSchema),
    mode: 'onTouched',
    defaultValues: { reason: '' },
  });
  // A reason being sent is not asked about: that would say nothing is returned yet. Nor does it
  // hold the move to the next document waiting.
  const unsaved = useUnsavedChanges(formState.isDirty && !pending);
  const { sentFrom, mayFocus } = useActionFocus();

  const onSubmit = handleSubmit(async (values) => {
    sentFrom();
    try {
      await onReturn(values);
      unsaved.saved(onClose);
    } catch (failure) {
      placeServerErrors(failure, returnFields, setError);
    }
  });

  return (
    <FormDialog title={title} unsaved={unsaved} busy={pending} onClose={onClose}>
      {(close) => (
        <>
          <p style={{ color: token.colorTextSecondary }}>{help}</p>
          <SaveErrors
            error={error}
            fields={returnFields}
            conflictMessage={conflictMessage}
            failedMessage={failedMessage}
            mayFocus={mayFocus}
          />
          <Form
            layout="vertical"
            requiredMark={requiredMark}
            aria-label={title}
            onFinish={() => void onSubmit()}
            noValidate
          >
            <TextField
              control={control}
              name="reason"
              idPrefix="return"
              label={text.reasonLabel}
              required={required}
              multiline
              extra={note}
            />
            <DialogButtons>
              <Button onClick={close}>{cancelLabel}</Button>
              <Button type="primary" htmlType="submit" loading={pending}>
                {confirmLabel}
              </Button>
            </DialogButtons>
          </Form>
        </>
      )}
    </FormDialog>
  );
}
