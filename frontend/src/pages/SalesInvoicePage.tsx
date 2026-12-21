import { getRouteApi } from '@tanstack/react-router';
import { Descriptions, Flex, Table, theme, type TableColumnsType } from 'antd';

import { CreditNoteAction } from '../components/CreditNoteAction';
import { EstimatedPph23 } from '../components/EstimatedPph23';
import { PrintLink } from '../components/PrintLink';
import { SettlementSection } from '../components/Settlement';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import { TaxInvoiceAction } from '../components/TaxInvoiceAction';
import type { SalesInvoice, SalesInvoiceLine } from '../lib/api/client';
import { formatDate, formatDateTime } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, formatQuantity, isPositive } from '../lib/money';
import { isPrintable, salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoices;
const shared = messages.documentForm;
const route = getRouteApi('/shell/sales/invoices/$salesInvoiceId');

export function SalesInvoicePage() {
  const { salesInvoiceId } = route.useParams();
  return (
    <SourceDocumentPage
      document={salesInvoices}
      id={salesInvoiceId}
      fields={invoiceFields}
      body={(invoice) => <InvoiceLines invoice={invoice} />}
      links={(invoice) => (
        <>
          <TaxInvoiceAction invoice={invoice} />
          <CreditNoteAction invoice={invoice} />
          {isPrintable(invoice) && (
            <PrintLink
              to="/print/sales/invoices/$salesInvoiceId"
              params={{ salesInvoiceId: invoice.id }}
            />
          )}
        </>
      )}
    />
  );
}

function invoiceFields(invoice: SalesInvoice) {
  return (
    <>
      <Descriptions.Item label={text.customerLabel}>
        {shared.refLabel(invoice.customer.code, invoice.customer.name)}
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
      {invoice.tax_invoice !== undefined && (
        <>
          <Descriptions.Item label={text.taxInvoiceNumberLabel}>
            {invoice.tax_invoice.number}
          </Descriptions.Item>
          <Descriptions.Item label={text.taxInvoiceDateLabel}>
            {formatDate(invoice.tax_invoice.date)}
          </Descriptions.Item>
          <Descriptions.Item label={text.taxInvoiceRecordedLabel}>
            {text.taxInvoiceRecordedBy(
              formatDateTime(invoice.tax_invoice.recorded_at),
              invoice.tax_invoice.recorded_by.email,
            )}
          </Descriptions.Item>
        </>
      )}
    </>
  );
}

/** `cancelled` adds the Nilai dibatalkan column, which only an invoice a Nota Kredit cancelled part of has. */
function lineColumns(minorUnit: number, cancelled: boolean): TableColumnsType<SalesInvoiceLine> {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  const cancelledColumn: TableColumnsType<SalesInvoiceLine> = cancelled
    ? [
        {
          title: text.cancelledLabel,
          key: 'cancelled',
          align: 'right',
          render: (_, line) => money(line.cancelled),
        },
      ]
    : [];
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.itemLabel,
      key: 'item',
      render: (_, { item }) => shared.refLabel(item.code, item.name),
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
    ...cancelledColumn,
    {
      title: text.taxCodeLabel,
      key: 'tax-code',
      render: (_, { tax_code }) =>
        tax_code === undefined ? text.noTax : shared.refLabel(tax_code.code, tax_code.name),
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
      render: (_, { revenue_account }) =>
        shared.refLabel(revenue_account.code, revenue_account.name),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? '' : shared.refLabel(cost_center.code, cost_center.name),
    },
  ];
}

function InvoiceLines({ invoice }: { invoice: SalesInvoice }) {
  const { token } = theme.useToken();
  const minorUnit = invoice.currency.minor_unit;
  const totals = [
    { id: 'sales-invoice-subtotal', label: text.subtotalLabel, amount: invoice.subtotal },
    { id: 'sales-invoice-total-dpp', label: text.totalDppLabel, amount: invoice.total_dpp },
    { id: 'sales-invoice-total-ppn', label: text.totalPpnLabel, amount: invoice.total_ppn },
    { id: 'sales-invoice-total', label: text.totalLabel, amount: invoice.total },
  ];
  return (
    <>
      <Table<SalesInvoiceLine>
        rowKey="line_no"
        columns={lineColumns(
          minorUnit,
          invoice.lines.some((line) => isPositive(line.cancelled)),
        )}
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
        {invoice.estimated_pph23 !== undefined && (
          <EstimatedPph23 amount={invoice.estimated_pph23} minorUnit={minorUnit} />
        )}
      </Flex>
      {invoice.settlement !== undefined && (
        <SettlementSection settlement={invoice.settlement} minorUnit={minorUnit} />
      )}
    </>
  );
}
