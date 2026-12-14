import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Flex,
  Popconfirm,
  Spin,
  Table,
  theme,
  type TableColumnsType,
} from 'antd';

import { ButtonLink } from '../components/ButtonLink';
import { PrintLink } from '../components/PrintLink';
import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { DocumentStatusTag } from '../components/DocumentStatusTag';
import { JournalEntrySection } from '../components/JournalEntrySection';
import { TransitionErrors } from '../components/TransitionErrors';
import { Unavailable } from '../components/Unavailable';
import { VoidDialog } from '../components/VoidDialog';
import { useMe } from '../hooks/useAuth';
import {
  useDeleteSalesInvoice,
  usePostSalesInvoice,
  useReturnSalesInvoiceToDraft,
  useSalesInvoice,
  useSubmitSalesInvoice,
  useVoidSalesInvoice,
} from '../hooks/useSalesInvoices';
import type { Me, SalesInvoice, SalesInvoiceLine } from '../lib/api/client';
import { NotFoundError, PermissionDeniedError, VersionConflictError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import { formatQuantity } from '../lib/salesInvoiceForm';

const text = messages.salesInvoices;
const route = getRouteApi('/shell/sales/invoices/$salesInvoiceId');
const dateTimeFormat = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long', timeStyle: 'short' });

export function SalesInvoicePage() {
  return (
    <RequirePermission permission="sales_invoice.read">
      <SalesInvoiceContent />
    </RequirePermission>
  );
}

function SalesInvoiceContent() {
  const { salesInvoiceId } = route.useParams();
  const query = useSalesInvoice(salesInvoiceId);
  const me = useMe();

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (query.isError) {
    return (
      <Unavailable
        message={query.error instanceof NotFoundError ? text.notFound : text.loadFailed}
        back={{ to: '/sales/invoices' }}
        backLabel={text.backToList}
      />
    );
  }
  if (query.data === undefined || me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }
  return <SalesInvoiceDetail invoice={query.data} actions={invoiceActions(query.data, me.data)} />;
}

function lineColumns(minorUnit: number): TableColumnsType<SalesInvoiceLine> {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return [
    { title: text.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.itemLabel,
      key: 'item',
      render: (_, { item }) => text.refLabel(item.code, item.name),
    },
    { title: text.descriptionLabel, dataIndex: 'description', key: 'description' },
    {
      title: text.quantityLabel,
      key: 'quantity',
      align: 'right',
      render: (_, line) => formatQuantity(line.quantity),
    },
    { title: text.unitLabel, dataIndex: 'unit', key: 'unit' },
    {
      title: text.unitPriceLabel,
      key: 'unit-price',
      align: 'right',
      render: (_, line) => money(line.unit_price),
    },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, line) => money(line.amount),
    },
    {
      title: text.taxCodeLabel,
      key: 'tax-code',
      render: (_, { tax_code }) =>
        tax_code === undefined ? text.noTax : text.refLabel(tax_code.code, tax_code.name),
    },
    {
      title: text.dppLabel,
      key: 'dpp',
      align: 'right',
      render: (_, line) => money(line.dpp_amount),
    },
    {
      title: text.ppnLabel,
      key: 'ppn',
      align: 'right',
      render: (_, line) => money(line.ppn_amount),
    },
    {
      title: text.revenueAccountLabel,
      key: 'revenue-account',
      render: (_, { revenue_account }) => text.refLabel(revenue_account.code, revenue_account.name),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? '' : text.refLabel(cost_center.code, cost_center.name),
    },
  ];
}

/** What the User may do with the invoice in its current status. */
interface InvoiceActions {
  /** Edit or delete: only a DRAFT, by whoever may create invoices. */
  editable: boolean;
  submittable: boolean;
  /** Sent back by its submitter, or by the reviewer who would otherwise post it. */
  returnable: boolean;
  postable: boolean;
  /** Only a POSTED invoice is voided, and only once. */
  voidable: boolean;
  /** A posted invoice has its official number to print; a voided one prints marked. */
  printable: boolean;
}

function invoiceActions(invoice: SalesInvoice, me: Me): InvoiceActions {
  const draft = invoice.status === 'DRAFT';
  return {
    editable: draft && can(me, 'sales_invoice.create'),
    submittable: draft && can(me, 'sales_invoice.submit'),
    returnable:
      invoice.status === 'SUBMITTED' &&
      (can(me, 'sales_invoice.submit') || can(me, 'sales_invoice.post')),
    postable: invoice.status === 'SUBMITTED' && can(me, 'sales_invoice.post'),
    voidable: invoice.status === 'POSTED' && can(me, 'sales_invoice.void'),
    printable: invoice.status === 'POSTED' || invoice.status === 'VOIDED',
  };
}

interface SalesInvoiceDetailProps {
  invoice: SalesInvoice;
  actions: InvoiceActions;
}

function SalesInvoiceDetail({ invoice, actions }: SalesInvoiceDetailProps) {
  const { token } = theme.useToken();
  const navigate = useNavigate();
  const remove = useDeleteSalesInvoice();
  const submit = useSubmitSalesInvoice();
  const returnToDraft = useReturnSalesInvoiceToDraft();
  const post = usePostSalesInvoice();
  const voidInvoice = useVoidSalesInvoice();
  const [voiding, setVoiding] = useState(false);
  const current = { id: invoice.id, version: invoice.version };
  const minorUnit = invoice.currency.minor_unit;
  const title = text.detailTitle(invoice.number ?? invoice.draft_code);
  const totals = [
    { id: 'sales-invoice-subtotal', label: text.subtotalLabel, amount: invoice.subtotal },
    { id: 'sales-invoice-total-dpp', label: text.totalDppLabel, amount: invoice.total_dpp },
    { id: 'sales-invoice-total-ppn', label: text.totalPpnLabel, amount: invoice.total_ppn },
    { id: 'sales-invoice-total', label: text.totalLabel, amount: invoice.total },
  ];

  const onDelete = async () => {
    try {
      await remove.mutateAsync({ id: invoice.id, version: invoice.version });
      await navigate({ to: '/sales/invoices' });
    } catch {
      // The alert below says why; the invoice stays on screen.
    }
  };

  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{title}</h1>}
      extra={
        <Flex gap={token.marginSM}>
          <Link to="/sales/invoices">{text.backToList}</Link>
          {actions.printable && (
            <PrintLink
              to="/print/sales/invoices/$salesInvoiceId"
              params={{ salesInvoiceId: invoice.id }}
            />
          )}
          {actions.submittable && (
            <Button
              type="primary"
              loading={submit.isPending}
              onClick={() => {
                returnToDraft.reset();
                submit.mutate(current);
              }}
            >
              {text.submit}
            </Button>
          )}
          {actions.postable && (
            <Button
              type="primary"
              loading={post.isPending}
              onClick={() => {
                submit.reset();
                returnToDraft.reset();
                post.mutate(current);
              }}
            >
              {text.post}
            </Button>
          )}
          {actions.voidable && (
            <Button
              danger
              onClick={() => {
                setVoiding(true);
              }}
            >
              {text.void}
            </Button>
          )}
          {actions.returnable && (
            <Button
              loading={returnToDraft.isPending}
              onClick={() => {
                submit.reset();
                post.reset();
                returnToDraft.mutate(current);
              }}
            >
              {text.returnToDraft}
            </Button>
          )}
          {actions.editable && (
            <>
              <ButtonLink
                to="/sales/invoices/$salesInvoiceId/edit"
                params={{ salesInvoiceId: invoice.id }}
              >
                {text.edit}
              </ButtonLink>
              <Popconfirm
                title={text.deleteConfirm(invoice.draft_code)}
                description={text.deleteHelp}
                okText={text.confirmDelete}
                cancelText={text.cancel}
                okButtonProps={{ danger: true, loading: remove.isPending }}
                onConfirm={() => void onDelete()}
              >
                <Button danger>{text.delete}</Button>
              </Popconfirm>
            </>
          )}
        </Flex>
      }
    >
      {remove.error !== null && (
        <Alert
          type={remove.error instanceof VersionConflictError ? 'warning' : 'error'}
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={remove.error instanceof VersionConflictError ? text.conflict : text.deleteFailed}
        />
      )}
      <TransitionErrors
        error={submit.error}
        rejectedMessage={text.submitRejected}
        failedMessage={text.submitFailed}
        conflictMessage={text.conflict}
        lineError={text.lineError}
      />
      <TransitionErrors
        error={post.error}
        rejectedMessage={text.postRejected}
        failedMessage={text.postFailed}
        conflictMessage={text.conflict}
        lineError={text.lineError}
      />
      <TransitionErrors
        error={returnToDraft.error}
        rejectedMessage={text.returnRejected}
        failedMessage={text.returnFailed}
        conflictMessage={text.conflict}
        lineError={text.lineError}
      />
      <Descriptions column={2} style={{ marginBottom: token.marginLG }}>
        <Descriptions.Item label={text.codeLabel}>{invoice.draft_code}</Descriptions.Item>
        {invoice.number !== undefined && (
          <Descriptions.Item label={text.numberLabel}>{invoice.number}</Descriptions.Item>
        )}
        <Descriptions.Item label={text.statusLabel}>
          <DocumentStatusTag status={invoice.status} labels={text.status} />
        </Descriptions.Item>
        <Descriptions.Item label={text.customerLabel}>
          {text.refLabel(invoice.customer.code, invoice.customer.name)}
        </Descriptions.Item>
        {invoice.billed_customer !== undefined && (
          <>
            <Descriptions.Item label={text.billedCustomerLabel}>
              {invoice.billed_customer.name}
            </Descriptions.Item>
            <Descriptions.Item label={text.billedAddressLabel}>
              {invoice.billed_customer.billing_address}
            </Descriptions.Item>
            {invoice.billed_customer.npwp !== undefined && (
              <Descriptions.Item label={text.billedNpwpLabel}>
                {invoice.billed_customer.npwp}
              </Descriptions.Item>
            )}
            {invoice.billed_customer.nitku !== undefined && (
              <Descriptions.Item label={text.billedNitkuLabel}>
                {invoice.billed_customer.nitku}
              </Descriptions.Item>
            )}
          </>
        )}
        <Descriptions.Item label={text.invoiceDateLabel}>
          {formatDate(invoice.invoice_date)}
        </Descriptions.Item>
        <Descriptions.Item label={text.dueDateLabel}>
          {formatDate(invoice.due_date)}
        </Descriptions.Item>
        {invoice.customer_reference !== undefined && (
          <Descriptions.Item label={text.customerReferenceLabel}>
            {invoice.customer_reference}
          </Descriptions.Item>
        )}
        <Descriptions.Item label={text.currencyLabel}>
          {text.currencyValue(invoice.currency.code, invoice.exchange_rate)}
        </Descriptions.Item>
        {invoice.notes !== undefined && (
          <Descriptions.Item label={text.notesLabel}>{invoice.notes}</Descriptions.Item>
        )}
        <Descriptions.Item label={text.createdLabel}>
          {text.byAt(dateTimeFormat.format(new Date(invoice.created_at)), invoice.created_by.email)}
        </Descriptions.Item>
        <Descriptions.Item label={text.updatedLabel}>
          {text.byAt(dateTimeFormat.format(new Date(invoice.updated_at)), invoice.updated_by.email)}
        </Descriptions.Item>
        {invoice.submitted_at !== undefined && invoice.submitted_by !== undefined && (
          <Descriptions.Item label={text.submittedLabel}>
            {text.byAt(
              dateTimeFormat.format(new Date(invoice.submitted_at)),
              invoice.submitted_by.email,
            )}
          </Descriptions.Item>
        )}
        {invoice.posted_at !== undefined && invoice.posted_by !== undefined && (
          <Descriptions.Item label={text.postedLabel}>
            {text.byAt(dateTimeFormat.format(new Date(invoice.posted_at)), invoice.posted_by.email)}
          </Descriptions.Item>
        )}
        {invoice.voided_at !== undefined && invoice.voided_by !== undefined && (
          <Descriptions.Item label={text.voidedLabel}>
            {text.byAt(dateTimeFormat.format(new Date(invoice.voided_at)), invoice.voided_by.email)}
          </Descriptions.Item>
        )}
        {invoice.void_date !== undefined && (
          <Descriptions.Item label={text.voidDateLabel}>
            {formatDate(invoice.void_date)}
          </Descriptions.Item>
        )}
        {invoice.void_reason !== undefined && (
          <Descriptions.Item label={text.voidReasonShownLabel}>
            {invoice.void_reason}
          </Descriptions.Item>
        )}
      </Descriptions>
      <Table<SalesInvoiceLine>
        rowKey="line_no"
        columns={lineColumns(minorUnit)}
        dataSource={invoice.lines}
        pagination={false}
        scroll={{ x: 'max-content' }}
        style={{ marginBottom: token.marginMD }}
      />
      <Flex vertical align="end" gap={token.marginXXS}>
        {totals.map(({ id, label, amount }) => (
          <span key={id} style={{ whiteSpace: 'nowrap' }}>
            <span id={id}>{label}</span>:{' '}
            <output aria-labelledby={id}>{formatAmount(amount, minorUnit)}</output>
          </span>
        ))}
      </Flex>
      {invoice.journal_entry !== undefined && (
        <JournalEntrySection
          id="sales-invoice-journal-entry-title"
          title={text.journalEntryTitle}
          help={text.journalEntryHelp}
          entry={invoice.journal_entry}
          minorUnit={minorUnit}
        />
      )}
      {invoice.reversal_journal_entry !== undefined && (
        <JournalEntrySection
          id="sales-invoice-reversal-title"
          title={text.reversalTitle}
          help={text.reversalHelp(formatDate(invoice.reversal_journal_entry.entry_date))}
          entry={invoice.reversal_journal_entry}
          minorUnit={minorUnit}
        />
      )}
      {voiding && (
        <VoidDialog
          title={text.voidTitle(invoice.number ?? invoice.draft_code)}
          help={text.voidHelp}
          confirmLabel={text.confirmVoid}
          conflictMessage={text.conflict}
          failedMessage={text.voidFailed}
          onVoid={(values) => voidInvoice.mutateAsync({ ...current, ...values })}
          pending={voidInvoice.isPending}
          error={voidInvoice.error}
          onClose={() => {
            voidInvoice.reset();
            setVoiding(false);
          }}
        />
      )}
    </Card>
  );
}
