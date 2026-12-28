import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button, Card, Form } from 'antd';
import { useForm, useWatch } from 'react-hook-form';

import { CheckboxGroupField } from './CheckboxGroupField';
import { DateField } from './DocumentFormFields';
import styles from './DocumentFormPage.module.css';
import { FormBar } from './FormBar';
import { FormColumn } from './FormColumn';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { SelectField } from './SelectField';
import { TextField } from './TextField';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';
import {
  useCreateInvoiceHandover,
  useInvoiceHandoverFormOptions,
} from '../hooks/useInvoiceHandovers';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { formatDate, today } from '../lib/dates';
import {
  type HandoverValues,
  handoverEnclosures,
  handoverFields,
  handoverSchema,
} from '../lib/invoiceHandover';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { placeServerErrors } from '../lib/serverErrors';

const text = messages.invoiceHandovers;

/** A new Tanda Terima, filled in with what `start` names. */
export function InvoiceHandoverForm({
  start,
}: {
  start: { customer_id: string; invoice_id: string };
}) {
  const navigate = useNavigate();
  const save = useCreateInvoiceHandover();
  const { control, handleSubmit, setError, formState } = useForm<HandoverValues>({
    resolver: zodResolver(handoverSchema),
    mode: 'onTouched',
    defaultValues: {
      customer_id: start.customer_id,
      handover_date: today(),
      invoice_ids: start.invoice_id === '' ? [] : [start.invoice_id],
      enclosures: [],
      other_enclosures: '',
      notes: '',
    },
  });
  const unsaved = useUnsavedChanges(formState.isDirty);
  const customerId = useWatch({ control, name: 'customer_id' });
  const customers = useInvoiceHandoverFormOptions('');
  const offered = useInvoiceHandoverFormOptions(customerId, customerId !== '');
  const invoices = customerId === '' ? undefined : offered.data?.invoices;
  const minorUnit = offered.data?.currency.minor_unit ?? 0;
  const chosen = useWatch({ control, name: 'invoice_ids' });

  const onSubmit = handleSubmit(async (values) => {
    try {
      const saved = await save.mutateAsync(values);
      if (!unsaved.saved()) {
        void navigate({
          to: '/sales/invoice-handovers/$invoiceHandoverId',
          params: { invoiceHandoverId: saved.id },
          ignoreBlocker: true,
          state: { notice: text.saved(saved.number) },
        });
      }
    } catch (error) {
      // Other failures are shown above the form.
      placeServerErrors(error, handoverFields, setError);
    }
  });

  return (
    <>
      <UnsavedChangesDialog changes={unsaved} />
      <SaveErrors
        error={save.error}
        fields={handoverFields}
        conflictMessage={text.conflict}
        failedMessage={text.saveFailed}
      />
      <Form
        layout="vertical"
        requiredMark={requiredMark}
        aria-label={text.newTitle}
        onFinish={() => void onSubmit()}
        noValidate
        className={styles.form ?? ''}
      >
        <Card>
          <FormColumn>
            <SelectField
              control={control}
              idPrefix="invoice-handover"
              name="customer_id"
              label={text.customerLabel}
              required
              source={{ query: customers, failedMessage: text.customersFailed }}
              options={(customers.data?.customers ?? []).map(({ id, code, name }) => ({
                value: id,
                label: messages.documentForm.refLabel(code, name),
              }))}
            />
            <DateField
              control={control}
              idPrefix="invoice-handover"
              id="invoice-handover-handover_date"
              name="handover_date"
              label={text.handoverDateLabel}
              required
            />
            <CheckboxGroupField
              control={control}
              idPrefix="invoice-handover"
              name="invoice_ids"
              label={text.invoicesLabel}
              extra={text.invoicesHelp}
              note={
                customerId === ''
                  ? text.chooseCustomerFirst
                  : invoices?.length === 0
                    ? text.noInvoices
                    : undefined
              }
              options={invoices?.map(({ id, kind, number, invoice_date, total }) => ({
                value: id,
                label: text.invoiceOption(
                  text.kind[kind],
                  number,
                  formatDate(invoice_date),
                  formatAmount(total, minorUnit),
                ),
              }))}
              source={{ query: offered, failedMessage: text.invoicesFailed }}
            />
            <CheckboxGroupField
              control={control}
              idPrefix="invoice-handover"
              name="enclosures"
              label={text.enclosuresLabel}
              extra={text.enclosuresHelp}
              required={false}
              options={handoverEnclosures.map((value) => ({ value, label: text.enclosure[value] }))}
            />
            <TextField
              control={control}
              idPrefix="invoice-handover"
              name="other_enclosures"
              label={text.otherEnclosuresLabel}
            />
            <TextField
              control={control}
              idPrefix="invoice-handover"
              name="notes"
              label={text.notesLabel}
              multiline
            />
          </FormColumn>
        </Card>
        <FormBar
          errorCount={Object.keys(formState.errors).length}
          submitCount={formState.submitCount}
          hints={null}
          total={<span>{text.chosenCount(chosen.length)}</span>}
        >
          <Link to="/sales/invoice-handovers">{text.cancelLink}</Link>
          <Button type="primary" htmlType="submit" loading={save.isPending}>
            {text.save}
          </Button>
        </FormBar>
      </Form>
    </>
  );
}
