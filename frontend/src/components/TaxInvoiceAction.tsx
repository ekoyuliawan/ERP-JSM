import { zodResolver } from '@hookform/resolvers/zod';
import { Button, Form, theme, Typography } from 'antd';
import { type ReactNode, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';

import { useMe } from '../hooks/useAuth';
import { FirstDrawing, useFirstDrawing } from '../hooks/useFirstDrawing';
import { useKeepFocusInPage } from '../hooks/useKeepFocusInPage';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { APBill, Permission, TaxInvoiceInput } from '../lib/api/client';
import { formatDate, formatDateTime } from '../lib/dates';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';
import {
  asksFirstDate,
  firstTaxInvoiceDate,
  type TaxInvoiceChange,
  type TaxInvoiceValues,
  taxInvoiceFields,
  taxInvoiceInput,
  type TaxInvoiceLateness,
  taxInvoiceLateWarning,
  taxInvoiceSchema,
} from '../lib/taxInvoiceForm';
import { DateField } from './DocumentFormFields';
import { DialogButtons } from './Dialog';
import { FormDialog } from './FormDialog';
import type { MoreAction } from './MoreActions';
import { requiredMark } from './RequiredMark';
import { SaveErrors } from './SaveErrors';
import { SettledWarning } from './SettledWarning';
import { SideSection } from './SideSection';
import styles from './TaxInvoiceAction.module.css';
import { TextField } from './TextField';

const dateId = 'tax-invoice-date';

/** The words of Catat Faktur Pajak on one kind of document. */
interface TaxInvoiceText {
  recordTaxInvoice: string;
  taxInvoiceHelp: string;
  taxInvoiceNumberLabel: string;
  taxInvoiceDateLabel: string;
  taxInvoiceFirstDateLabel: string;
  taxInvoiceFirstDateHelp: string;
  taxInvoiceFirstDateKept: (date: string) => string;
  taxInvoiceReplaces: (date: string) => string;
  taxInvoiceRecordedLabel: string;
  taxInvoiceRecordedBy: (at: string, name: string) => string;
  taxInvoiceColumn: string;
  taxInvoiceMissing: string;
  saveTaxInvoice: string;
  cancelTaxInvoice: string;
  taxInvoiceConflict: string;
  taxInvoiceFailed: string;
}

type TaxInvoice = APBill['tax_invoice'];

interface TaxInvoiceDocument {
  id: string;
  status: APBill['status'];
  tax_invoice?: TaxInvoice;
}

interface TaxInvoiceRecording {
  permission: Permission;
  text: TaxInvoiceText;
  record: {
    mutateAsync: (change: TaxInvoiceChange) => Promise<unknown>;
    isPending: boolean;
    error: Error | null;
    reset: () => void;
  };
  /** Whether the document is waiting for one, so that recording it is the next step. */
  awaits: boolean;
  /** Warns of a Faktur Pajak dated late; left out where the lateness is not JSM's. */
  lateness?: TaxInvoiceLateness;
}

/**
 * Catat Faktur Pajak: what a posted Faktur Penjualan or Tagihan Vendor offers its tax staff, and
 * the dialog that copies the Faktur Pajak's number and date onto it. The record a document waits
 * for is a button of its own, the tax staff's next step; any other is rare, under Aksi lain.
 */
export function useTaxInvoiceAction(
  document: TaxInvoiceDocument,
  { permission, text, record, awaits, lateness }: TaxInvoiceRecording,
): { more: MoreAction[]; button: ReactNode; dialog: ReactNode } {
  const me = useMe();
  const [open, setOpen] = useState(false);
  const offered = me.data !== undefined && can(me.data, permission) && document.status === 'POSTED';
  const next = awaits && document.tax_invoice === undefined;
  const ask = () => {
    record.reset();
    setOpen(true);
  };
  return {
    more:
      offered && !next ? [{ key: 'tax-invoice', label: text.recordTaxInvoice, onSelect: ask }] : [],
    button: offered && next && <TaxInvoiceButton label={text.recordTaxInvoice} onClick={ask} />,
    // An open dialog outlives the Permission: a save refused for lack of it says so there.
    dialog: document.status === 'POSTED' && open && (
      <TaxInvoiceDialog
        recorded={document.tax_invoice}
        lateness={lateness}
        text={text}
        onSave={(input) => record.mutateAsync({ id: document.id, ...input })}
        pending={record.isPending}
        error={record.error}
        onClose={() => {
          setOpen(false);
        }}
      />
    ),
  };
}

/**
 * The Faktur Pajak of a document among its related ones: its number and date and who recorded it,
 * or that one is `awaited`; nothing for any other document.
 */
export function TaxInvoiceRow({
  text,
  taxInvoice,
  awaited,
  lateness,
}: {
  text: TaxInvoiceText;
  taxInvoice: TaxInvoice;
  awaited: boolean;
  /** As in useTaxInvoiceAction; left out also on a voided document. */
  lateness?: TaxInvoiceLateness | undefined;
}) {
  if (taxInvoice === undefined && !awaited) {
    return null;
  }
  const warning =
    taxInvoice === undefined || lateness === undefined
      ? null
      : taxInvoiceLateWarning(taxInvoice.first_date, lateness);
  return (
    <SideSection title={text.taxInvoiceColumn}>
      <div>{taxInvoice?.number ?? text.taxInvoiceMissing}</div>
      {taxInvoice !== undefined && (
        <Typography.Text type="secondary">
          <div>{formatDate(taxInvoice.date)}</div>
          {taxInvoice.first_date !== taxInvoice.date && (
            <div>{text.taxInvoiceReplaces(formatDate(taxInvoice.first_date))}</div>
          )}
          <div>
            {text.taxInvoiceRecordedLabel}:{' '}
            {text.taxInvoiceRecordedBy(
              formatDateTime(taxInvoice.recorded_at),
              taxInvoice.recorded_by.name,
            )}
          </div>
        </Typography.Text>
      )}
      {warning !== null && (
        <Typography.Text type="warning">
          <div className={styles.recorded}>{warning}</div>
        </Typography.Text>
      )}
    </SideSection>
  );
}

/** Catat Faktur Pajak as a button of its own. The first record takes it away. */
function TaxInvoiceButton({ label, onClick }: { label: string; onClick: () => void }) {
  const keepFocus = useKeepFocusInPage();
  return (
    // Around the button: AntD's ref does not run a ref's cleanup.
    <span ref={keepFocus} style={{ display: 'contents' }}>
      <Button onClick={onClick}>{label}</Button>
    </span>
  );
}

interface TaxInvoiceDialogProps {
  recorded: TaxInvoice;
  lateness: TaxInvoiceLateness | undefined;
  text: TaxInvoiceText;
  onSave: (input: TaxInvoiceInput) => Promise<unknown>;
  pending: boolean;
  error: Error | null;
  onClose: () => void;
}

function TaxInvoiceDialog({
  recorded,
  lateness,
  text,
  onSave,
  pending,
  error,
  onClose,
}: TaxInvoiceDialogProps) {
  const { token } = theme.useToken();
  const held = recorded?.number ?? '';
  const { control, handleSubmit, setError, trigger, formState } = useForm<TaxInvoiceValues>({
    resolver: zodResolver(taxInvoiceSchema(held)),
    mode: 'onTouched',
    defaultValues: { number: held, date: recorded?.date ?? '', first_date: '' },
  });
  const [number, date, first_date] = useWatch({ control, name: ['number', 'date', 'first_date'] });
  const warning =
    lateness === undefined
      ? null
      : taxInvoiceLateWarning(
          firstTaxInvoiceDate({ number, date, first_date }, recorded),
          lateness,
        );
  const isFirstDrawing = useFirstDrawing();
  const unsaved = useUnsavedChanges(formState.isDirty);

  const onSubmit = handleSubmit(async (values) => {
    try {
      await onSave(taxInvoiceInput(values, held));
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
              onChanged={() => {
                if (formState.isSubmitted) {
                  void trigger('first_date');
                }
              }}
            />
            {asksFirstDate(number, held) && (
              <DateField
                control={control}
                name="first_date"
                idPrefix="tax-invoice"
                label={text.taxInvoiceFirstDateLabel}
                extra={
                  recorded !== undefined && number.trim() === held
                    ? text.taxInvoiceFirstDateKept(formatDate(recorded.first_date))
                    : text.taxInvoiceFirstDateHelp
                }
                required={number.trim() !== held}
                id={`${dateId}-first`}
              />
            )}
            {lateness !== undefined && (
              <div className={styles.lateness}>
                {/* One that holds as the dialog opens is there at once, and moves nothing. */}
                <FirstDrawing value={isFirstDrawing}>
                  <SettledWarning type="warning" message={warning} />
                </FirstDrawing>
              </div>
            )}
            <DialogButtons>
              <Button onClick={close}>{text.cancelTaxInvoice}</Button>
              <Button type="primary" htmlType="submit" loading={pending}>
                {text.saveTaxInvoice}
              </Button>
            </DialogButtons>
          </Form>
        </>
      )}
    </FormDialog>
  );
}
