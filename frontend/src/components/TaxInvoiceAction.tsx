import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Flex, Form, Input, Modal, theme } from 'antd';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { useMe } from '../hooks/useAuth';
import { useRecordTaxInvoice } from '../hooks/useSalesInvoices';
import type { SalesInvoice } from '../lib/api/client';
import { can } from '../lib/permissions';
import { messages } from '../lib/messages';
import { placeServerErrors } from '../lib/serverErrors';
import { type TaxInvoiceValues, taxInvoiceFields, taxInvoiceSchema } from '../lib/taxInvoiceForm';
import { FormField } from './FormField';
import { SaveErrors } from './SaveErrors';
import { TextField } from './TextField';

const text = messages.salesInvoices;
const dateId = 'tax-invoice-date';

/**
 * Catat Faktur Pajak: the button a posted Faktur Penjualan offers its tax staff, and the dialog
 * that copies the Faktur Pajak's number and date from Coretax onto it.
 */
export function TaxInvoiceAction({ invoice }: { invoice: SalesInvoice }) {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const record = useRecordTaxInvoice();
  if (
    me.data === undefined ||
    !can(me.data, 'faktur_pajak.update') ||
    invoice.status !== 'POSTED'
  ) {
    return null;
  }
  return (
    <>
      <Button
        onClick={() => {
          record.reset();
          setOpen(true);
        }}
      >
        {text.recordTaxInvoice}
      </Button>
      {open && (
        <TaxInvoiceDialog
          invoice={invoice}
          onSave={(values) => record.mutateAsync({ id: invoice.id, ...values })}
          pending={record.isPending}
          error={record.error}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

interface TaxInvoiceDialogProps {
  invoice: SalesInvoice;
  /** Records the Faktur Pajak; the dialog closes once it resolves and shows why if it rejects. */
  onSave: (values: TaxInvoiceValues) => Promise<unknown>;
  pending: boolean;
  error: Error | null;
  onClose: () => void;
}

function TaxInvoiceDialog({ invoice, onSave, pending, error, onClose }: TaxInvoiceDialogProps) {
  const { token } = theme.useToken();
  const { control, handleSubmit, setError } = useForm<TaxInvoiceValues>({
    resolver: zodResolver(taxInvoiceSchema),
    mode: 'onTouched',
    defaultValues: {
      number: invoice.tax_invoice?.number ?? '',
      date: invoice.tax_invoice?.date ?? '',
    },
  });

  const onSubmit = handleSubmit(async (values) => {
    try {
      await onSave(values);
      onClose();
    } catch (failure) {
      placeServerErrors(failure, taxInvoiceFields, setError);
    }
  });

  return (
    <Modal open title={text.recordTaxInvoice} onCancel={onClose} footer={null} destroyOnHidden>
      <p style={{ color: token.colorTextSecondary }}>{text.taxInvoiceHelp}</p>
      <SaveErrors
        error={error}
        fields={taxInvoiceFields}
        conflictMessage={text.taxInvoiceConflict}
        failedMessage={text.taxInvoiceFailed}
      />
      <Form
        layout="vertical"
        aria-label={text.recordTaxInvoice}
        onFinish={() => void onSubmit()}
        noValidate
      >
        <TextField
          control={control}
          name="number"
          idPrefix="tax-invoice"
          label={text.taxInvoiceNumberLabel}
        />
        <FormField
          control={control}
          name="date"
          idPrefix="tax-invoice"
          label={text.taxInvoiceDateLabel}
          id={dateId}
        >
          {(field, describedBy) => <Input id={dateId} type="date" {...field} {...describedBy} />}
        </FormField>
        <Flex justify="end" gap={token.marginSM}>
          <Button onClick={onClose}>{text.cancelTaxInvoice}</Button>
          <Button type="primary" htmlType="submit" loading={pending}>
            {text.saveTaxInvoice}
          </Button>
        </Flex>
      </Form>
    </Modal>
  );
}
