import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from '@tanstack/react-router';
import { Button, ConfigProvider, Flex, Form } from 'antd';
import { useContext, useMemo } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { Amount } from './Amount';
import { CheckboxGroupField } from './CheckboxGroupField';
import { DateField } from './DocumentFormFields';
import formStyles from './DocumentFormPage.module.css';
import { FormBar } from './FormBar';
import { HeaderField, HeaderFields } from './HeaderFields';
import { HandoverDocumentsField } from './HandoverDocumentsField';
import styles from './InvoiceHandoverForm.module.css';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { KeyHints } from './KeyHints';
import { SelectField } from './SelectField';
import { TextField } from './TextField';
import { UnsavedChangesDialog } from './UnsavedChangesDialog';
import { useMediaQuery } from '../hooks/useMediaQuery';
import { useFocusFirstEmpty } from '../hooks/useFocusFirstEmpty';
import { useOneSave } from '../hooks/useOneSave';
import { useSaveKeys } from '../hooks/useSaveKeys';
import { usePageHelp, useScreenShortcuts } from '../hooks/useScreenShortcuts';
import {
  useCreateInvoiceHandover,
  useInvoiceHandoverFormOptions,
} from '../hooks/useInvoiceHandovers';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import { today } from '../lib/dates';
import {
  type HandoverValues,
  handoverEnclosures,
  handoverFields,
  handoverSchema,
} from '../lib/invoiceHandover';
import { afterIsian, beforeIsian } from '../lib/formKeys';
import { messages } from '../lib/messages';
import { OpenHelpContext } from '../lib/pageHelp';
import { formatAmount, sumAmounts } from '../lib/money';
import { placeServerErrors } from '../lib/serverErrors';
import { saveOnceShortcuts } from '../lib/shortcuts';
import { shortFormQuery, shortHeadTheme } from '../theme';

const text = messages.invoiceHandovers;

/** What the chosen documents come to, exactly. */
function sumChosen(
  invoices: { id: string; total: string }[] | undefined,
  chosen: string[],
): string {
  return sumAmounts(
    (invoices ?? []).filter(({ id }) => chosen.includes(id)).map(({ total }) => total),
  );
}

/** A new Tanda Terima, filled in with what `start` names. */
export function InvoiceHandoverForm({
  start,
}: {
  start: { customer_id: string; invoice_id: string };
}) {
  usePageHelp(messages.help.handoverForm);
  const isShort = useMediaQuery(shortFormQuery);
  const navigate = useNavigate();
  const save = useCreateInvoiceHandover();
  const form = useForm<HandoverValues>({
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
  const { control, handleSubmit, setError, formState } = form;
  useFocusFirstEmpty(form, ['customer_id', 'handover_date']);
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
  // A second save asked for before the first is on its way would make a second Tanda Terima.
  const send = useOneSave(onSubmit);
  useSaveKeys({ save: send, submit: send });
  const shortcuts = useMemo(() => saveOnceShortcuts(text.save), []);
  useScreenShortcuts(shortcuts.list);
  const openHelp = useContext(OpenHelpContext);
  // Yellow only once it can be saved, as on a document's form.
  const isReady = formState.isValid;

  return (
    <>
      <UnsavedChangesDialog
        changes={unsaved}
        title={messages.unsavedChanges.discardTitle(text.newTitle)}
      />
      <div className={formStyles.messages}>
        <SaveErrors
          error={save.error}
          fields={handoverFields}
          conflictMessage={text.conflict}
          failedMessage={text.saveFailed}
        />
      </div>
      <Form
        layout="vertical"
        requiredMark={requiredMark}
        aria-label={text.newTitle}
        noValidate
        rootClassName={formStyles.sheet ?? ''}
        // Saved by its button and its keys only: Enter in an isian goes on to the next one.
        onKeyDownCapture={(event) => {
          beforeIsian(event, () => undefined);
        }}
        onKeyDown={(event) => {
          afterIsian(event, () => undefined);
        }}
      >
        {/* The fields stand as those of a document's form do. */}
        <ConfigProvider theme={isShort ? shortHeadTheme : {}}>
          <div className={`${formStyles.head ?? ''} ${styles.head ?? ''}`}>
            <HeaderFields>
              <HeaderField holds="name">
                <SelectField
                  control={control}
                  idPrefix="invoice-handover"
                  name="customer_id"
                  label={text.customerLabel}
                  placeholder={text.customerLabel}
                  required
                  source={{ query: customers, failedMessage: text.customersFailed }}
                  options={(customers.data?.customers ?? []).map(({ id, code, name }) => ({
                    value: id,
                    label: messages.documentForm.refLabel(code, name),
                  }))}
                />
              </HeaderField>
              <HeaderField>
                <DateField
                  control={control}
                  idPrefix="invoice-handover"
                  id="invoice-handover-handover_date"
                  name="handover_date"
                  label={text.handoverDateLabel}
                  required
                />
              </HeaderField>
              <HeaderField holds="name">
                <TextField
                  control={control}
                  idPrefix="invoice-handover"
                  name="other_enclosures"
                  label={text.otherEnclosuresLabel}
                />
              </HeaderField>
              <HeaderField holds="name">
                <TextField
                  control={control}
                  idPrefix="invoice-handover"
                  name="notes"
                  label={text.notesLabel}
                  multiline
                />
              </HeaderField>
            </HeaderFields>
            <div className={styles.enclosures}>
              <CheckboxGroupField
                control={control}
                idPrefix="invoice-handover"
                name="enclosures"
                label={text.enclosuresLabel}
                extra={text.enclosuresHelp}
                required={false}
                inline
                options={handoverEnclosures.map((value) => ({
                  value,
                  label: text.enclosure[value],
                }))}
              />
            </div>
          </div>
        </ConfigProvider>
        <HandoverDocumentsField
          control={control}
          invoices={invoices}
          minorUnit={minorUnit}
          query={offered}
          note={
            customerId === ''
              ? text.chooseCustomerFirst
              : invoices?.length === 0
                ? text.noInvoices
                : undefined
          }
        />
        <FormBar
          errorCount={Object.keys(formState.errors).length}
          submitCount={formState.submitCount}
          // While something is wrong that is all there is to say, as on a document's form.
          hints={
            Object.keys(formState.errors).length > 0 ? null : (
              <Flex className={styles.hints ?? ''} align="center" gap="small">
                <KeyHints hints={shortcuts.saveHints} />
                <Button type="link" className={styles.shortcutsLink ?? ''} onClick={openHelp}>
                  {messages.documentForm.shortcutsLink}
                </Button>
              </Flex>
            )
          }
          total={
            <span className={styles.total}>
              <span>{text.chosenCount(chosen.length)}</span>
              <strong>
                {text.totalLabel}{' '}
                <Amount shown={formatAmount(sumChosen(invoices, chosen), minorUnit)} />
              </strong>
            </span>
          }
        >
          <Link to="/sales/invoice-handovers">{text.cancelLink}</Link>
          <Button type={isReady ? 'primary' : 'default'} loading={save.isPending} onClick={send}>
            {text.save}
          </Button>
        </FormBar>
      </Form>
    </>
  );
}
