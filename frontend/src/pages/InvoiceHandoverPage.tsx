import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { ProhibitIcon } from '@phosphor-icons/react/dist/csr/Prohibit';
import { getRouteApi } from '@tanstack/react-router';
import { Button, Form, theme, Typography, type TableColumnsType } from 'antd';
import { useState } from 'react';
import { useForm } from 'react-hook-form';

import { Amount } from '../components/Amount';
import { DateField } from '../components/DocumentFormFields';
import { DocumentSheet } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { Forbidden } from '../components/Forbidden';
import { DialogButtons } from '../components/Dialog';
import { FormDialog } from '../components/FormDialog';
import { InvoiceHandoverStatusLabel } from '../components/InvoiceHandoverStatusLabel';
import { LoadFailed } from '../components/LoadFailed';
import { MoreActions } from '../components/MoreActions';
import { PrintLink } from '../components/PrintLink';
import { RequirePermission } from '../components/RequirePermission';
import { requiredMark } from '../components/RequiredMark';
import { SaveErrors } from '../components/SaveErrors';
import { SheetDetails, type SheetFact } from '../components/SheetDetails';
import { SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { SideSection } from '../components/SideSection';
import { SuccessMessage } from '../components/SuccessMessage';
import { TextField } from '../components/TextField';
import { type TrailStep, TrailSteps } from '../components/TrailSteps';
import { Loading, Unavailable } from '../components/Unavailable';
import { usePageHelp } from '../hooks/useScreenShortcuts';
import { useActionFocus } from '../hooks/useActionFocus';
import { useMe } from '../hooks/useAuth';
import { useChangeInvoiceHandover, useInvoiceHandover } from '../hooks/useInvoiceHandovers';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePageSubject } from '../hooks/usePageSubject';
import { useRememberOpened } from '../hooks/useRememberOpened';
import { useArrivalNotice } from '../hooks/useSaveOutcome';
import { useUnsavedChanges } from '../hooks/useUnsavedChanges';
import type { InvoiceHandover, InvoiceHandoverInvoice, Me } from '../lib/api/client';
import { NotFoundError, PermissionDeniedError } from '../lib/api/errors';
import { formatDate, today } from '../lib/dates';
import {
  type HandoverCancelValues,
  type HandoverReceiptValues,
  handoverCancelFields,
  handoverCancelSchema,
  handoverReceiptFields,
  handoverReceiptSchema,
} from '../lib/invoiceHandover';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import { placeServerErrors } from '../lib/serverErrors';
import { customerDeposits, salesInvoices, documentPage } from '../lib/sourceDocuments';
import { DocumentNumber } from '../components/DocumentNumber';

const text = messages.invoiceHandovers;
const route = getRouteApi('/shell/sales/invoice-handovers/$invoiceHandoverId');
const back = { to: '/sales/invoice-handovers' } as const;

export function InvoiceHandoverPage() {
  const { invoiceHandoverId } = route.useParams();
  return (
    <RequirePermission permission="invoice_handover.read">
      {/* Another handover starts afresh: what was said of this one stays behind. */}
      <HandoverContent key={invoiceHandoverId} id={invoiceHandoverId} />
    </RequirePermission>
  );
}

function HandoverContent({ id }: { id: string }) {
  const query = useInvoiceHandover(id);
  const failure = useLoadFailure(query);
  const me = useMe();
  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const gone = query.error instanceof NotFoundError;
  if (query.data === undefined && failure !== null) {
    return (
      <Unavailable
        title={text.title}
        message={gone ? text.notFound : text.loadFailed}
        retry={gone ? [] : [query]}
        back={back}
        backLabel={text.backToList}
      />
    );
  }
  if (query.data === undefined || me.data === undefined) {
    return <Loading title={text.title} />;
  }
  return (
    <HandoverDetail
      handover={query.data}
      me={me.data}
      reloadFailure={failure === null ? undefined : { message: text.loadFailed, retry: [query] }}
    />
  );
}

type Dialog = 'receipt' | 'cancel';

interface HandoverDetailProps {
  handover: InvoiceHandover;
  me: Me;
  reloadFailure:
    { message: string; retry: readonly ReturnType<typeof useInvoiceHandover>[] } | undefined;
}

function HandoverDetail({ handover, me, reloadFailure }: HandoverDetailProps) {
  usePageHelp(messages.help.handover);
  const { token } = theme.useToken();
  const [dialog, setDialog] = useState<Dialog>();
  const [done, setDone] = useState<string>();
  const { notice, forget } = useArrivalNotice();
  usePageSubject(text.detailTitle(handover.number));
  useRememberOpened(handover.id, handover.number);
  const minorUnit = handover.currency.minor_unit;
  const cancelled = handover.status === 'CANCELLED';
  const money = (amount: string) => formatAmount(amount, minorUnit);
  const open = (which: Dialog) => {
    forget();
    setDone(undefined);
    setDialog(which);
  };
  const closeWith = (message: string) => {
    setDialog(undefined);
    setDone(message);
  };
  const receipt = handover.receipt;

  return (
    <>
      <DocumentSheet
        title={handover.number}
        kind={text.title}
        standing={<InvoiceHandoverStatusLabel status={handover.status} />}
        party={{
          label: text.customerLabel,
          name: messages.documentForm.refLabel(handover.customer.code, handover.customer.name),
        }}
        facts={[
          { label: text.handoverDateLabel, value: formatDate(handover.handover_date) },
          {
            label: text.receivedDateLabel,
            value: receipt === undefined ? text.notReceived : formatDate(receipt.received_date),
          },
          {
            label: text.totalLabel,
            money: true,
            value: <Amount shown={money(handover.total)} struck={cancelled} />,
          },
        ]}
        actions={
          <>
            <MoreActions
              label={text.moreActions}
              actions={
                !cancelled && can(me, 'invoice_handover.void')
                  ? [
                      {
                        key: 'cancel',
                        label: text.cancel,
                        danger: true,
                        onSelect: () => {
                          open('cancel');
                        },
                      },
                    ]
                  : []
              }
            />
            <PrintLink
              to="/print/sales/invoice-handovers/$invoiceHandoverId"
              params={{ invoiceHandoverId: handover.id }}
            />
            {!cancelled && can(me, 'invoice_handover.update') && (
              <Button
                // The next step while it waits; a correction is not.
                type={receipt === undefined ? 'primary' : 'default'}
                onClick={() => {
                  open('receipt');
                }}
              >
                {receipt === undefined ? text.recordReceipt : text.correctReceipt}
              </Button>
            )}
          </>
        }
        notices={
          <>
            {reloadFailure !== undefined && (
              <LoadFailed {...reloadFailure} style={{ marginBottom: token.marginMD }} />
            )}
            {(done ?? notice) !== undefined && <SuccessMessage message={done ?? notice ?? ''} />}
          </>
        }
        aside={<HandoverTrail handover={handover} />}
      >
        <HandoverSheet handover={handover} />
      </DocumentSheet>
      {dialog === 'receipt' && (
        <ReceiptDialog
          handover={handover}
          onClose={() => {
            setDialog(undefined);
          }}
          onDone={() => {
            closeWith(text.received);
          }}
        />
      )}
      {dialog === 'cancel' && (
        <CancelDialog
          handover={handover}
          onClose={() => {
            setDialog(undefined);
          }}
          onDone={() => {
            closeWith(text.cancelled);
          }}
        />
      )}
    </>
  );
}

function HandoverTrail({ handover }: { handover: InvoiceHandover }) {
  const { created_by: createdBy, created_at: createdAt, receipt, cancellation } = handover;
  const steps: TrailStep[] = [
    { Icon: CheckCircleIcon, label: text.createdLabel, at: createdAt, by: createdBy.name },
    ...(receipt === undefined
      ? []
      : [
          {
            Icon: CheckCircleIcon,
            label: text.receivedLabel,
            at: receipt.recorded_at,
            by: receipt.recorded_by.name,
          },
        ]),
    ...(cancellation === undefined
      ? []
      : [
          {
            Icon: ProhibitIcon,
            label: text.cancelledLabel,
            at: cancellation.cancelled_at,
            by: cancellation.cancelled_by.name,
            notes: [text.cancelReason(cancellation.reason)],
          },
        ]),
  ];
  return (
    <SideSection title={text.trailTitle}>
      <TrailSteps steps={steps} />
    </SideSection>
  );
}

function HandoverSheet({ handover }: { handover: InvoiceHandover }) {
  const minorUnit = handover.currency.minor_unit;
  const facts: SheetFact[] = [
    { label: text.recipientLabel, value: handover.receipt?.recipient_name },
    {
      label: text.enclosuresLabel,
      value:
        handover.enclosures.length === 0
          ? undefined
          : handover.enclosures.map((value) => text.enclosure[value]).join(', '),
    },
    { label: text.otherEnclosuresLabel, value: handover.other_enclosures },
  ];
  return (
    <>
      <SheetLines<InvoiceHandoverInvoice>
        rowKey="id"
        label={text.invoicesLabel}
        columns={invoiceColumns(minorUnit)}
        dataSource={handover.invoices}
      />
      <SheetFoot
        notes={<SheetNotes label={text.notesLabel} notes={handover.notes} />}
        details={
          <SheetDetails
            facts={facts}
            party={
              <SheetParty
                label={text.customerLabel}
                name={handover.customer.name}
                lines={[handover.billing_address]}
              />
            }
          />
        }
      >
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            {
              id: 'invoice-handover-total',
              label: text.totalLabel,
              amount: handover.total,
              final: true,
            },
          ]}
        />
      </SheetFoot>
    </>
  );
}

/** Where each kind of document opens, and the Permission to read it. */
const handed = { SALES_INVOICE: salesInvoices, CUSTOMER_DEPOSIT: customerDeposits };

function invoiceColumns(minorUnit: number): TableColumnsType<InvoiceHandoverInvoice> {
  return [
    {
      title: text.kindColumn,
      key: 'kind',
      render: (_, { kind }) => text.kind[kind],
    },
    {
      title: text.invoiceColumn,
      key: 'number',
      render: (_, { id, kind, number, status }) => (
        <>
          {/* As heavy as the number links of the other tables, and never broken. */}
          <Typography.Text strong style={{ whiteSpace: 'nowrap' }}>
            <DocumentNumber page={documentPage(handed[kind], id)}>{number}</DocumentNumber>
          </Typography.Text>
          {status === 'VOIDED' && (
            <Typography.Text type="danger"> {text.voidedInvoice}</Typography.Text>
          )}
        </>
      ),
    },
    {
      title: text.invoiceDateColumn,
      key: 'date',
      render: (_, { invoice_date }) => formatDate(invoice_date),
    },
    {
      title: text.dueDateColumn,
      key: 'due-date',
      render: (_, { due_date }) => formatDate(due_date),
    },
    {
      title: text.taxInvoiceColumn,
      key: 'tax-invoice',
      render: (_, { tax_invoice_number }) => tax_invoice_number,
    },
    {
      title: text.amountColumn,
      key: 'amount',
      align: 'right',
      fixed: 'end',
      render: (_, { total, status }) => (
        <Amount shown={formatAmount(total, minorUnit)} struck={status === 'VOIDED'} />
      ),
    },
  ];
}

interface HandoverDialogProps {
  handover: InvoiceHandover;
  onClose: () => void;
  onDone: () => void;
}

function ReceiptDialog({ handover, onClose, onDone }: HandoverDialogProps) {
  const { token } = theme.useToken();
  const change = useChangeInvoiceHandover(handover);
  const { control, handleSubmit, setError, formState } = useForm<HandoverReceiptValues>({
    resolver: zodResolver(handoverReceiptSchema),
    mode: 'onTouched',
    defaultValues: {
      recipient_name: handover.receipt?.recipient_name ?? '',
      received_date: handover.receipt?.received_date ?? today(),
    },
  });
  const unsaved = useUnsavedChanges(formState.isDirty);
  const { sentFrom, mayFocus } = useActionFocus();
  // Read once: saving a first penerimaan must not rename the dialog as it closes.
  const [title] = useState(() =>
    handover.receipt === undefined
      ? text.receiptTitle(handover.number)
      : text.correctTitle(handover.number),
  );
  const onSubmit = handleSubmit(async (body) => {
    sentFrom();
    try {
      await change.mutateAsync({ action: 'receipt', body });
      unsaved.saved(onDone);
    } catch (error) {
      placeServerErrors(error, handoverReceiptFields, setError);
    }
  });
  return (
    <FormDialog title={title} unsaved={unsaved} onClose={onClose}>
      {(close) => (
        <>
          <p style={{ color: token.colorTextSecondary }}>{text.receiptHelp}</p>
          <SaveErrors
            error={change.error}
            fields={handoverReceiptFields}
            conflictMessage={text.conflict}
            failedMessage={text.saveFailed}
            mayFocus={mayFocus}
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
              idPrefix="handover-receipt"
              name="recipient_name"
              label={text.recipientLabel}
              required
            />
            <DateField
              control={control}
              idPrefix="handover-receipt"
              id="handover-receipt-received_date"
              name="received_date"
              label={text.receivedDateLabel}
              required
            />
            <DialogButtons>
              <Button onClick={close}>{text.receiptCancel}</Button>
              <Button type="primary" htmlType="submit" loading={change.isPending}>
                {text.receiptSubmit}
              </Button>
            </DialogButtons>
          </Form>
        </>
      )}
    </FormDialog>
  );
}

function CancelDialog({ handover, onClose, onDone }: HandoverDialogProps) {
  const { token } = theme.useToken();
  const change = useChangeInvoiceHandover(handover);
  const { control, handleSubmit, setError, formState } = useForm<HandoverCancelValues>({
    resolver: zodResolver(handoverCancelSchema),
    mode: 'onTouched',
    defaultValues: { reason: '' },
  });
  const unsaved = useUnsavedChanges(formState.isDirty);
  const { sentFrom, mayFocus } = useActionFocus();
  const title = text.cancelTitle(handover.number);
  const onSubmit = handleSubmit(async (body) => {
    sentFrom();
    try {
      await change.mutateAsync({ action: 'cancel', body });
      unsaved.saved(onDone);
    } catch (error) {
      placeServerErrors(error, handoverCancelFields, setError);
    }
  });
  return (
    <FormDialog title={title} unsaved={unsaved} onClose={onClose}>
      {(close) => (
        <>
          <p style={{ color: token.colorTextSecondary }}>{text.cancelHelp}</p>
          <SaveErrors
            error={change.error}
            fields={handoverCancelFields}
            conflictMessage={text.conflict}
            failedMessage={text.saveFailed}
            mayFocus={mayFocus}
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
              idPrefix="handover-cancel"
              name="reason"
              label={text.cancelReasonLabel}
              required
              multiline
            />
            <DialogButtons>
              <Button onClick={close}>{text.dialogClose}</Button>
              <Button type="primary" danger htmlType="submit" loading={change.isPending}>
                {text.confirmCancel}
              </Button>
            </DialogButtons>
          </Form>
        </>
      )}
    </FormDialog>
  );
}
