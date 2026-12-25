import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Flex, Form, theme } from 'antd';
import { useForm } from 'react-hook-form';

import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import {
  useReceiveWithholdingCertificates,
  useReceiveWithholdingCorrections,
} from '../hooks/useWithholdingCertificates';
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
import { FormDialog } from './FormDialog';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';

const text = messages.withholdingCertificates;
const idPrefix = 'withholding-receive';

interface ReceiveWithholdingCertificatesDialogProps {
  /** The Bukti Potong to record: one number and date covers all of them. */
  certificateIds: readonly string[];
  /** Whether it records the corrected Bukti Potong of those waiting for one, not a first one. */
  correction?: boolean;
  onClose: () => void;
  /** Called once the server has recorded these Bukti Potong, before the dialog is closed. */
  onReceived: (certificateIds: readonly string[]) => void;
}

/**
 * Records the number and date of the Bukti Potong a Pelanggan handed over for the selected ones: a first one, or
 * with `correction` the corrected one of those waiting for a correction.
 */
export function ReceiveWithholdingCertificatesDialog({
  certificateIds,
  correction = false,
  onClose,
  onReceived,
}: ReceiveWithholdingCertificatesDialogProps) {
  const { token } = theme.useToken();
  const receiveFirst = useReceiveWithholdingCertificates();
  const receiveCorrection = useReceiveWithholdingCorrections();
  const receive = correction ? receiveCorrection : receiveFirst;
  const { control, handleSubmit, setError, formState } = useForm<ReceiveValues>({
    resolver: zodResolver(receiveSchema),
    mode: 'onTouched',
    defaultValues: { ...receiveDefaults, received_date: today() },
  });
  const unsaved = useUnsavedChanges(formState.isDirty);

  const onSubmit = handleSubmit(async (values) => {
    try {
      await receive.mutateAsync({ certificate_ids: [...certificateIds], ...values });
      onReceived(certificateIds);
      unsaved.saved(onClose);
    } catch (failure) {
      placeServerErrors(failure, receiveFields, setError);
    }
  });

  const title = correction ? text.receiveCorrectionTitle : text.receiveTitle;
  const intro = correction ? text.receiveCorrectionIntro : text.receiveIntro;

  return (
    <FormDialog title={title} unsaved={unsaved} onClose={onClose}>
      {(close) => (
        <>
          <p style={{ color: token.colorTextSecondary }}>{intro(certificateIds.length)}</p>
          <SaveErrors
            error={receive.error}
            fields={receiveFields}
            conflictMessage={text.conflict}
            failedMessage={correction ? text.receiveCorrectionFailed : text.receiveFailed}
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
              name="number"
              idPrefix={idPrefix}
              label={text.numberFieldLabel}
              required
            />
            <DateField
              control={control}
              idPrefix={idPrefix}
              name="received_date"
              label={text.receivedDateFieldLabel}
              required
              id={`${idPrefix}-received-date`}
            />
            <Flex justify="end" gap={token.marginSM}>
              <Button onClick={close}>{text.cancel}</Button>
              <Button type="primary" htmlType="submit" loading={receive.isPending}>
                {text.submit}
              </Button>
            </Flex>
          </Form>
        </>
      )}
    </FormDialog>
  );
}
