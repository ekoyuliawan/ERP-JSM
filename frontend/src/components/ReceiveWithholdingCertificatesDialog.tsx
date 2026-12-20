import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Flex, Form, Modal, theme } from 'antd';
import { useForm } from 'react-hook-form';

import { useReceiveWithholdingCertificates } from '../hooks/useWithholdingCertificates';
import { today } from '../lib/dates';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import {
  type ReceiveValues,
  receiveDefaults,
  receiveFields,
  receiveSchema,
} from '../lib/withholdingCertificateForm';
import { DateField } from './DocumentFormFields';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';

const text = messages.withholdingCertificates;
const idPrefix = 'withholding-receive';

interface ReceiveWithholdingCertificatesDialogProps {
  /** The Bukti Potong to record: one number and date covers all of them. */
  certificateIds: readonly string[];
  onClose: () => void;
  /** Called once the server has recorded the Bukti Potong. */
  onReceived: () => void;
}

/** Records the number and date of the Bukti Potong a Pelanggan handed over for the selected ones. */
export function ReceiveWithholdingCertificatesDialog({
  certificateIds,
  onClose,
  onReceived,
}: ReceiveWithholdingCertificatesDialogProps) {
  const { token } = theme.useToken();
  const receive = useReceiveWithholdingCertificates();
  const { control, handleSubmit, setError } = useForm<ReceiveValues>({
    resolver: zodResolver(receiveSchema),
    mode: 'onTouched',
    defaultValues: { ...receiveDefaults, received_date: today() },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await receive.mutateAsync({ certificate_ids: [...certificateIds], ...values });
      onReceived();
    } catch (failure) {
      placeServerErrors(failure, receiveFields, setError);
    }
  });

  return (
    <Modal open title={text.receiveTitle} onCancel={onClose} footer={null} destroyOnHidden>
      <p style={{ color: token.colorTextSecondary }}>{text.receiveIntro(certificateIds.length)}</p>
      <SaveErrors
        error={receive.error}
        fields={receiveFields}
        conflictMessage={text.conflict}
        failedMessage={text.receiveFailed}
      />
      <Form
        layout="vertical"
        aria-label={text.receiveTitle}
        onFinish={() => void onSubmit()}
        noValidate
      >
        <TextField
          control={control}
          name="number"
          idPrefix={idPrefix}
          label={text.numberFieldLabel}
        />
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="received_date"
          label={text.receivedDateFieldLabel}
          id={`${idPrefix}-received-date`}
        />
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancel}</Button>
          <Button type="primary" htmlType="submit" loading={receive.isPending}>
            {text.submit}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}
