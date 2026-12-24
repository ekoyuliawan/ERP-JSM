import { getRouteApi } from '@tanstack/react-router';
import { Button, Flex, Typography, theme, type TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { useCreditNoteAction } from '../components/CreditNoteAction';
import type { KeyFigure, KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { EstimatedPph23 } from '../components/EstimatedPph23';
import { PrintLink } from '../components/PrintLink';
import { PaidShare, SettlementRelated, SettlementStanding } from '../components/Settlement';
import { SheetHead } from '../components/SheetHead';
import { SheetLines } from '../components/SheetLines';
import { SheetParty } from '../components/SheetParty';
import { SideNote } from '../components/SideSection';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import { useTaxInvoiceAction } from '../components/TaxInvoiceAction';
import type { SalesInvoice, SalesInvoiceLine } from '../lib/api/client';
import { daysBetween, formatDate, formatDateTime, today } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, formatQuantity, isPositive } from '../lib/money';
import { isPrintable, salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoices;
const shared = messages.documentForm;
const settlementText = messages.settlement;
const route = getRouteApi('/shell/sales/invoices/$salesInvoiceId');

export function SalesInvoicePage() {
  const { salesInvoiceId } = route.useParams();
  return (
    <SourceDocumentPage
      document={salesInvoices}
      id={salesInvoiceId}
      arrangement={{
        party: (invoice) => shared.refLabel(invoice.customer.code, invoice.customer.name),
        standing: (invoice) =>
          invoice.settlement !== undefined && (
            <SettlementStanding status={invoice.settlement.status} />
          ),
        figures: invoiceFigures,
        sheet: (invoice) => <InvoiceSheet invoice={invoice} />,
        related: (invoice) =>
          invoice.settlement !== undefined && (
            <SettlementRelated
              settlement={invoice.settlement}
              minorUnit={invoice.currency.minor_unit}
            />
          ),
        afterTrail: (invoice) =>
          invoice.estimated_pph23 !== undefined && (
            <SideNote>
              <EstimatedPph23
                amount={invoice.estimated_pph23}
                minorUnit={invoice.currency.minor_unit}
              />
            </SideNote>
          ),
        useActions: useInvoiceActions,
      }}
    />
  );
}

function useInvoiceActions(invoice: SalesInvoice): DocumentActions {
  const taxInvoice = useTaxInvoiceAction(invoice);
  const creditNote = useCreditNoteAction(invoice);
  // Recording it is the tax staff's own next step; replacing it is rare.
  const unrecorded = invoice.tax_invoice === undefined;
  return {
    more: [
      ...(taxInvoice.offered && !unrecorded
        ? [{ key: 'tax-invoice', label: text.recordTaxInvoice, onSelect: taxInvoice.ask }]
        : []),
      ...(creditNote === undefined ? [] : [creditNote]),
    ],
    buttons: (
      <>
        {taxInvoice.offered && unrecorded && (
          <Button onClick={taxInvoice.ask}>{text.recordTaxInvoice}</Button>
        )}
        {isPrintable(invoice) && (
          <PrintLink
            to="/print/sales/invoices/$salesInvoiceId"
            params={{ salesInvoiceId: invoice.id }}
          />
        )}
      </>
    ),
    dialogs: taxInvoice.dialog,
  };
}

/** What it still owes once posted, its Total before; when it falls due; and its Faktur Pajak. */
function invoiceFigures(invoice: SalesInvoice): KeyFigures {
  const minorUnit = invoice.currency.minor_unit;
  const { settlement, tax_invoice: taxInvoice } = invoice;
  const lead: KeyFigure =
    settlement === undefined
      ? {
          label: text.totalLabel,
          lead: true,
          value: (
            <Amount
              shown={formatAmount(invoice.total, minorUnit)}
              struck={invoice.status === 'VOIDED'}
            />
          ),
        }
      : {
          label: settlementText.outstandingLabel,
          lead: true,
          value: <Amount shown={formatAmount(settlement.outstanding, minorUnit)} />,
          note: <PaidShare settlement={settlement} total={invoice.total} minorUnit={minorUnit} />,
        };
  const due: KeyFigure = {
    label: text.dueDateLabel,
    value: formatDate(invoice.due_date),
    ...(settlement !== undefined &&
      isPositive(settlement.outstanding) && { note: <Countdown due={invoice.due_date} /> }),
  };
  const faktur: KeyFigure | undefined =
    invoice.status !== 'POSTED' && taxInvoice === undefined
      ? undefined
      : {
          label: text.taxInvoiceColumn,
          value: taxInvoice?.number ?? text.taxInvoiceMissing,
          ...(taxInvoice !== undefined && { note: formatDate(taxInvoice.date) }),
        };
  return [lead, due, faktur];
}

/** How long until the due date, or since it, on the User's own calendar. */
function Countdown({ due }: { due: string }) {
  const days = daysBetween(today(), due);
  if (days < 0) {
    return <Typography.Text type="danger">{text.overdueBy(-days)}</Typography.Text>;
  }
  return days === 0 ? text.dueToday : text.dueIn(days);
}

/** "Net 30", or with its discount for paying early "2/10 n/30". */
function termText({ net_days, discount_percent, discount_days }: PaymentTerm): string {
  return discount_percent === undefined || discount_days === undefined
    ? text.paymentTermNet(net_days)
    : text.paymentTermDiscount(formatQuantity(discount_percent), discount_days, net_days);
}

type PaymentTerm = NonNullable<SalesInvoice['payment_term']>;

/** The Faktur as a document: who it bills, its own dates and references, lines, and totals. */
function InvoiceSheet({ invoice }: { invoice: SalesInvoice }) {
  const { token } = theme.useToken();
  const billed = invoice.billed_customer;
  const facts = [
    { label: text.invoiceDateLabel, value: formatDate(invoice.invoice_date) },
    {
      label: messages.customers.paymentTermLabel,
      value: invoice.payment_term === undefined ? undefined : termText(invoice.payment_term),
    },
    { label: text.customerReferenceLabel, value: invoice.customer_reference },
    {
      label: text.currencyLabel,
      value: text.currencyValue(invoice.currency.code, invoice.exchange_rate),
    },
    // Before Posting the title carries the Kode itself.
    {
      label: messages.sourceDocument(salesInvoices.label).codeLabel,
      value: invoice.number === undefined ? undefined : invoice.draft_code,
    },
    {
      label: text.taxInvoiceRecordedLabel,
      value:
        invoice.tax_invoice === undefined
          ? undefined
          : text.taxInvoiceRecordedBy(
              formatDateTime(invoice.tax_invoice.recorded_at),
              invoice.tax_invoice.recorded_by.email,
            ),
    },
  ];
  return (
    <>
      <SheetHead
        facts={facts}
        party={
          billed === undefined ? (
            <SheetParty label={text.customerLabel} name={invoice.customer.name} />
          ) : (
            <SheetParty
              label={text.billedCustomerLabel}
              name={billed.name}
              lines={[
                billed.billing_address,
                ...(billed.npwp === undefined ? [] : [`${text.billedNpwpLabel} ${billed.npwp}`]),
                ...(billed.nitku === undefined ? [] : [`${text.billedNitkuLabel} ${billed.nitku}`]),
              ]}
            />
          )
        }
      />
      <SheetLines<SalesInvoiceLine>
        rowKey="line_no"
        columns={lineColumns(
          invoice.currency.minor_unit,
          invoice.lines.some((line) => isPositive(line.cancelled)),
        )}
        dataSource={invoice.lines}
      />
      <Flex wrap gap={token.margin} justify="space-between" align="start">
        {invoice.notes === undefined ? null : (
          <SheetParty label={text.notesLabel} lines={[invoice.notes]} />
        )}
        <DocumentTotals
          minorUnit={invoice.currency.minor_unit}
          rows={[
            { id: 'sales-invoice-subtotal', label: text.subtotalLabel, amount: invoice.subtotal },
            { id: 'sales-invoice-total-dpp', label: text.totalDppLabel, amount: invoice.total_dpp },
            { id: 'sales-invoice-total-ppn', label: text.totalPpnLabel, amount: invoice.total_ppn },
            { id: 'sales-invoice-total', label: text.totalLabel, amount: invoice.total },
          ]}
        />
      </Flex>
    </>
  );
}

/** `cancelled` adds the Nilai dibatalkan column, which only an invoice a Nota Kredit cancelled part of has. */
function lineColumns(minorUnit: number, cancelled: boolean): TableColumnsType<SalesInvoiceLine> {
  const money = (amount: string) => <Amount shown={formatAmount(amount, minorUnit)} />;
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
      render: (_, line) => (
        // A name with no space would otherwise set the width of the column.
        <div style={{ overflowWrap: 'anywhere' }}>
          <Typography.Text strong>
            {shared.refLabel(line.item.code, line.item.name)}
          </Typography.Text>
          <div>{line.description}</div>
          <Typography.Text type="secondary">
            <span>{text.revenueAccountLabel}:</span>{' '}
            <span>{shared.refLabel(line.revenue_account.code, line.revenue_account.name)}</span>
          </Typography.Text>
        </div>
      ),
    },
    {
      title: text.quantityLabel,
      key: 'quantity',
      align: 'right',
      render: (_, line) => (
        <>
          <span>{formatQuantity(line.quantity)}</span> <span>{line.unit}</span>
        </>
      ),
    },
    {
      title: text.unitPriceLabel,
      key: 'unit-price',
      align: 'right',
      render: (_, line) => money(line.unit_price),
    },
    {
      title: text.taxCodeLabel,
      key: 'tax-code',
      render: (_, line) => (
        <>
          <div>
            {line.tax_code === undefined
              ? text.noTax
              : shared.refLabel(line.tax_code.code, line.tax_code.name)}
          </div>
          <Typography.Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
            <div>
              <span>{text.dppLabel}</span> <span>{money(line.dpp_amount)}</span>
            </div>
            <div>
              <span>{text.ppnLabel}</span> <span>{money(line.ppn_amount)}</span>
            </div>
          </Typography.Text>
        </>
      ),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? '' : shared.refLabel(cost_center.code, cost_center.name),
    },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, line) => money(line.amount),
    },
    ...cancelledColumn,
  ];
}
