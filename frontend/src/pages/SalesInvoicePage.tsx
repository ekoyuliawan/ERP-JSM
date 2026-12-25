import { getRouteApi } from '@tanstack/react-router';
import { Typography, type TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { ButtonLink } from '../components/ButtonLink';
import { useCopyInvoiceAction } from '../components/CopyInvoiceAction';
import { useCreditNoteAction } from '../components/CreditNoteAction';
import { CreateReceiptButton } from '../components/CreateReceiptButton';
import type { KeyFigure, KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { EstimatedPph23 } from '../components/EstimatedPph23';
import type { LinkAction } from '../components/MoreActions';
import { PrintLink } from '../components/PrintLink';
import { PaidShare, SettlementRelated, SettlementStanding } from '../components/Settlement';
import { closingFacts, SheetHead } from '../components/SheetHead';
import {
  LineCode,
  LineCostCenter,
  LineName,
  LineNote,
  SheetFoot,
  SheetLines,
} from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { SideNote } from '../components/SideSection';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import { TaxInvoiceButton, useTaxInvoiceAction } from '../components/TaxInvoiceAction';
import type { VoidBlock } from '../components/VoidBlockedDialog';
import type { SalesInvoice, SalesInvoiceLine } from '../lib/api/client';
import { hasLeftToCancel } from '../lib/creditNoteForm';
import { daysBetween, formatDate, formatDateTime, today } from '../lib/dates';
import { lineNumbers, uncentredLines } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import { formatAmount, formatQuantity, isPositive } from '../lib/money';
import { creditNotes, customerPayments, isPrintable, salesInvoices } from '../lib/sourceDocuments';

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
        party: {
          label: text.customerLabel,
          of: (invoice) => shared.refLabel(invoice.customer.code, invoice.customer.name),
        },
        date: (invoice) => invoice.invoice_date,
        lineChecks: (invoice) => ({
          zeroPrice: lineNumbers(invoice.lines, (line) => !isPositive(line.unit_price)),
          untaxed: lineNumbers(invoice.lines, (line) => line.tax_code === undefined),
          uncentred: uncentredLines(invoice.lines),
        }),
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
  const copy = useCopyInvoiceAction(invoice);
  // Recording it is the tax staff's own next step; replacing it is rare.
  const unrecorded = invoice.tax_invoice === undefined;
  return {
    more: [
      ...(taxInvoice.offered && !unrecorded
        ? [{ key: 'tax-invoice', label: text.recordTaxInvoice, onSelect: taxInvoice.ask }]
        : []),
      ...(creditNote === undefined ? [] : [creditNote]),
      ...(copy === undefined ? [] : [copy]),
    ],
    buttons: (
      <>
        {taxInvoice.offered && unrecorded && <TaxInvoiceButton onClick={taxInvoice.ask} />}
        {isPrintable(invoice) && (
          <PrintLink
            to="/print/sales/invoices/$salesInvoiceId"
            params={{ salesInvoiceId: invoice.id }}
          />
        )}
        <CreateReceiptButton invoice={invoice} />
      </>
    ),
    dialogs: taxInvoice.dialog,
    voidBlock: paidVoidBlock(invoice, creditNote),
  };
}

/** A settled invoice is not voided: its receipts are voided first, or a Nota Kredit cancels it. */
function paidVoidBlock(
  invoice: SalesInvoice,
  creditNote: LinkAction | undefined,
): VoidBlock | undefined {
  const { payments = [], credit_notes: notes = [] } = invoice.settlement ?? {};
  if (payments.length === 0) {
    return undefined;
  }
  return {
    title: text.voidPaidTitle,
    help: [
      hasLeftToCancel(invoice.lines) ? text.voidPaidHelp : text.voidPaidNothingLeftHelp,
      // Its Nota Kredit refuse the void too.
      ...(notes.length === 0 ? [] : [text.voidPaidNotesHelp]),
    ],
    documents: [
      ...payments.map((payment) => ({
        id: payment.customer_payment_id,
        number: payment.number,
        link: customerPayments.routes.detail(payment.customer_payment_id),
      })),
      ...notes.map((note) => ({
        id: note.credit_note_id,
        number: note.number,
        link: creditNotes.routes.detail(note.credit_note_id),
      })),
    ],
    action: creditNote !== undefined && (
      <ButtonLink {...creditNote.link} primary>
        {creditNote.label}
      </ButtonLink>
    ),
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
  const billed = invoice.billed_customer;
  const facts = [
    { label: text.invoiceDateLabel, value: formatDate(invoice.invoice_date) },
    {
      label: messages.customers.paymentTermLabel,
      value: invoice.payment_term === undefined ? undefined : termText(invoice.payment_term),
    },
    { label: text.customerReferenceLabel, value: invoice.customer_reference },
    ...closingFacts(text, salesInvoices.label, invoice),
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
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={invoice.notes} />
        <DocumentTotals
          minorUnit={invoice.currency.minor_unit}
          rows={[
            { id: 'sales-invoice-subtotal', label: text.subtotalLabel, amount: invoice.subtotal },
            { id: 'sales-invoice-total-dpp', label: text.totalDppLabel, amount: invoice.total_dpp },
            { id: 'sales-invoice-total-ppn', label: text.totalPpnLabel, amount: invoice.total_ppn },
            {
              id: 'sales-invoice-total',
              label: text.totalLabel,
              amount: invoice.total,
              final: true,
            },
          ]}
        />
      </SheetFoot>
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
          fixed: 'end',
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
        <LineName>
          <Typography.Text strong>
            {shared.refLabel(line.item.code, line.item.name)}
          </Typography.Text>
          <div>{line.description}</div>
          <LineNote>
            <span>{text.revenueAccountLabel}:</span>{' '}
            <span>{shared.refLabel(line.revenue_account.code, line.revenue_account.name)}</span>
          </LineNote>
        </LineName>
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
          <LineCode>{line.tax_code === undefined ? text.noTax : line.tax_code.code}</LineCode>
          {line.tax_code !== undefined && <LineNote>{line.tax_code.name}</LineNote>}
          <LineNote figure>
            <span>{text.dppLabel}</span> <span>{money(line.dpp_amount)}</span>
          </LineNote>
          <LineNote figure>
            <span>{text.ppnLabel}</span> <span>{money(line.ppn_amount)}</span>
          </LineNote>
        </>
      ),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) => <LineCostCenter costCenter={cost_center} />,
    },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      fixed: 'end',
      render: (_, line) => money(line.amount),
    },
    ...cancelledColumn,
  ];
}
