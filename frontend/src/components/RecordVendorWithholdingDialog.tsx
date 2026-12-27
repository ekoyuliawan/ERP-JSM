import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';

import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { useRecordVendorWithholding } from '../hooks/useVendorWithholdings';
import { today } from '../lib/dates';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import {
  type VendorWithholdingValues,
  vendorWithholdingFields,
  vendorWithholdingSchema,
} from '../lib/vendorWithholdingForm';
import { DateField } from './DocumentFormFields';
import { RecordDialog } from './RecordDialog';
import { TextField } from './TextField';

const text = messages.vendorWithholdings;
const idPrefix = 'vendor-withholding';

interface RecordVendorWithholdingDialogProps {
  /** The Tagihan Vendor of one Vendor: one number and date covers all of them. */
  billIds: readonly string[];
  onClose: () => void;
  /** Called once the server has recorded it, before the dialog is closed. */
  onRecorded: (billIds: readonly string[]) => void;
}

/** Records the number and date of the Bukti Potong the company made in Coretax. */
export function RecordVendorWithholdingDialog({
  billIds,
  onClose,
  onRecorded,
}: RecordVendorWithholdingDialogProps) {
  const record = useRecordVendorWithholding();
  const { control, handleSubmit, setError, formState } = useForm<VendorWithholdingValues>({
    resolver: zodResolver(vendorWithholdingSchema),
    mode: 'onTouched',
    defaultValues: { number: '', date: today() },
  });
  const unsaved = useUnsavedChanges(formState.isDirty);

  const onSubmit = handleSubmit(async (values) => {
    try {
      await record.mutateAsync({ ap_bill_ids: [...billIds], ...values });
      onRecorded(billIds);
      unsaved.saved(onClose);
    } catch (failure) {
      placeServerErrors(failure, vendorWithholdingFields, setError);
    }
  });

  return (
    <RecordDialog
      title={text.record}
      intro={text.recordIntro(billIds.length)}
      unsaved={unsaved}
      onClose={onClose}
      onSubmit={() => void onSubmit()}
      pending={record.isPending}
      error={record.error}
      fields={vendorWithholdingFields}
      conflictMessage={text.conflict}
      failedMessage={text.recordFailed}
      submitLabel={text.submit}
      cancelLabel={text.cancel}
    >
      <TextField
        control={control}
        name="number"
        idPrefix={idPrefix}
        label={text.numberLabel}
        required
      />
      <DateField
        control={control}
        idPrefix={idPrefix}
        name="date"
        label={text.dateLabel}
        required
        id={`${idPrefix}-date`}
      />
    </RecordDialog>
  );
}
