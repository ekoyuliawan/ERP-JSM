import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Flex, Form, Input, Modal, theme } from 'antd';
import { useForm } from 'react-hook-form';

import { today } from '../lib/dates';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import { type VoidValues, voidFields, voidSchema } from '../lib/voidForm';
import { FormField } from './FormField';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';

const text = messages.voidForm;
const voidDateId = 'void-date';

interface VoidDialogProps {
  /** Names the dialog, e.g. "Void Faktur Penjualan INV/2026/03/0001". */
  title: string;
  /** What a void does to this kind of document. */
  help: string;
  confirmLabel: string;
  conflictMessage: string;
  failedMessage: string;
  /** Voids the document; the dialog closes once it resolves and shows why if it rejects. */
  onVoid: (values: VoidValues) => Promise<unknown>;
  pending: boolean;
  /** The last void's error, shown above the form. */
  error: Error | null;
  onClose: () => void;
}

/** Asks for the void date (today unless changed) and the reason, then voids a posted document. */
export function VoidDialog({
  title,
  help,
  confirmLabel,
  conflictMessage,
  failedMessage,
  onVoid,
  pending,
  error,
  onClose,
}: VoidDialogProps) {
  const { token } = theme.useToken();
  const { control, handleSubmit, setError } = useForm<VoidValues>({
    resolver: zodResolver(voidSchema),
    mode: 'onTouched',
    defaultValues: { void_date: today(), reason: '' },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await onVoid(values);
      onClose();
    } catch (failure) {
      placeServerErrors(failure, voidFields, setError);
    }
  });

  return (
    <Modal open title={title} onCancel={onClose} footer={null} destroyOnHidden>
      <p style={{ color: token.colorTextSecondary }}>{help}</p>
      <SaveErrors
        error={error}
        fields={voidFields}
        conflictMessage={conflictMessage}
        failedMessage={failedMessage}
      />
      <Form layout="vertical" aria-label={title} onFinish={() => void onSubmit()} noValidate>
        <FormField
          control={control}
          name="void_date"
          idPrefix="void"
          label={text.dateLabel}
          id={voidDateId}
        >
          {(field, describedBy) => (
            <Input id={voidDateId} type="date" {...field} {...describedBy} />
          )}
        </FormField>
        <TextField
          control={control}
          name="reason"
          idPrefix="void"
          label={text.reasonLabel}
          multiline
        />
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" danger htmlType="submit" loading={pending}>
            {confirmLabel}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}
