import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Flex, Form, Input, Modal, theme } from 'antd';
import { Controller, useForm } from 'react-hook-form';

import { today } from '../lib/dates';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import { type VoidValues, voidFields, voidSchema } from '../lib/voidForm';
import { SaveErrors } from './SaveErrors';

const text = messages.voidForm;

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
        <Controller
          name="void_date"
          control={control}
          render={({ field, fieldState }) => {
            const id = 'void-date';
            const fieldHelp = fieldState.error?.message;
            return (
              <Form.Item
                label={text.dateLabel}
                htmlFor={id}
                validateStatus={fieldHelp === undefined ? '' : 'error'}
                help={
                  fieldHelp === undefined ? undefined : <span id={`${id}-help`}>{fieldHelp}</span>
                }
              >
                <Input
                  id={id}
                  type="date"
                  {...field}
                  aria-invalid={fieldHelp !== undefined}
                  aria-describedby={fieldHelp === undefined ? undefined : `${id}-help`}
                />
              </Form.Item>
            );
          }}
        />
        <Controller
          name="reason"
          control={control}
          render={({ field, fieldState }) => {
            const id = 'void-reason';
            const fieldHelp = fieldState.error?.message;
            return (
              <Form.Item
                label={text.reasonLabel}
                htmlFor={id}
                validateStatus={fieldHelp === undefined ? '' : 'error'}
                help={
                  fieldHelp === undefined ? undefined : <span id={`${id}-help`}>{fieldHelp}</span>
                }
              >
                <Input.TextArea
                  id={id}
                  rows={3}
                  {...field}
                  aria-invalid={fieldHelp !== undefined}
                  aria-describedby={fieldHelp === undefined ? undefined : `${id}-help`}
                />
              </Form.Item>
            );
          }}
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
