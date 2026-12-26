import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Flex, Form, theme } from 'antd';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { useMe } from '../hooks/useAuth';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useRecordTaxInvoice } from '../hooks/useSalesInvoices';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { SalesInvoice } from '../lib/api/client';
import { can } from '../lib/permissions';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import { type TaxInvoiceValues, taxInvoiceFields, taxInvoiceSchema } from '../lib/taxInvoiceForm';
import { DateField } from './DocumentFormFields';
import { FormDialog } from './FormDialog';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';

const text = messages.salesInvoices;
const dateId = 'tax-invoice-date';

/**
 * Catat Faktur Pajak: what a posted Faktur Penjualan offers its tax staff, and the dialog that
 * copies the Faktur Pajak's number and date from Coretax onto it.
 */
export function useTaxInvoiceAction(invoice: SalesInvoice) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const record = useRecordTaxInvoice();
  const offered =
    me.data !== undefined && can(me.data, 'faktur_pajak.update') && invoice.status === 'POSTED';
  return {
    offered,
    ask: () => {
      record.reset();
      setOpen(true);
    },
    // An open dialog outlives the Permission: a save refused for lack of it says so there.
    dialog: invoice.status === 'POSTED' && open && (
      <TaxInvoiceDialog
        invoice={invoice}
        onSave={(values) => record.mutateAsync({ id: invoice.id, ...values })}
        pending={record.isPending}
        error={record.error}
        onClose={() => {
          setOpen(false);
        }}
      />
    ),
  };
}

/** Catat Faktur Pajak as a button of its own. The first record takes it away. */
export function TaxInvoiceButton({ onClick }: { onClick: () => void }) {
  const keepFocus = useKeepFocusInPage();
  return (
    // Around the button: AntD's ref does not run a ref's cleanup.
    <span ref={keepFocus} style={{ display: 'contents' }}>
      <Button onClick={onClick}>{text.recordTaxInvoice}</Button>
    </span>
  );
}

interface TaxInvoiceDialogProps {
  invoice: SalesInvoice;
  onSave: (values: TaxInvoiceValues) => Promise<unknown>;
  pending: boolean;
  error: Error | null;
  onClose: () => void;
}

function TaxInvoiceDialog({ invoice, onSave, pending, error, onClose }: TaxInvoiceDialogProps) {
  const { token } = theme.useToken();
  const { control, handleSubmit, setError, formState } = useForm<TaxInvoiceValues>({
    resolver: zodResolver(taxInvoiceSchema),
    mode: 'onTouched',
    defaultValues: {
      number: invoice.tax_invoice?.number ?? '',
      date: invoice.tax_invoice?.date ?? '',
    },
  });
  const unsaved = useUnsavedChanges(formState.isDirty);

  const onSubmit = handleSubmit(async (values) => {
    try {
      await onSave(values);
      unsaved.saved(onClose);
    } catch (failure) {
      placeServerErrors(failure, taxInvoiceFields, setError);
    }
  });

  return (
    <FormDialog title={text.recordTaxInvoice} unsaved={unsaved} onClose={onClose}>
      {(close) => (
        <>
          <p style={{ color: token.colorTextSecondary }}>{text.taxInvoiceHelp}</p>
          <SaveErrors
            error={error}
            fields={taxInvoiceFields}
            conflictMessage={text.taxInvoiceConflict}
            failedMessage={text.taxInvoiceFailed}
          />
          <Form
            layout="vertical"
            requiredMark={requiredMark}
            aria-label={text.recordTaxInvoice}
            onFinish={() => void onSubmit()}
            noValidate
          >
            <TextField
              control={control}
              name="number"
              idPrefix="tax-invoice"
              label={text.taxInvoiceNumberLabel}
              required
            />
            <DateField
              control={control}
              name="date"
              idPrefix="tax-invoice"
              label={text.taxInvoiceDateLabel}
              required
              id={dateId}
            />
            <Flex justify="end" gap={token.marginSM}>
              <Button onClick={close}>{text.cancelTaxInvoice}</Button>
              <Button type="primary" htmlType="submit" loading={pending}>
                {text.saveTaxInvoice}
              </Button>
            </Flex>
          </Form>
        </>
      )}
    </FormDialog>
  );
}
