import { getRouteApi, Link } from '@tanstack/react-router';
import { Typography, type TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { ButtonLink } from '../components/ButtonLink';
import { useCopyInvoiceAction } from '../components/CopyInvoiceAction';
import { useCreditNoteAction } from '../components/CreditNoteAction';
import { CreateReceiptButton } from '../components/CreateReceiptButton';
import type { KeyFigure, KeyFigures } from '../components/DocumentSheet';
import { billDueFigure, taxInvoiceFigure } from '../components/BillFigures';
import { DocumentTotals } from '../components/DocumentTotals';
import { EstimatedPph23 } from '../components/EstimatedPph23';
import {
  CreateHandoverButton,
  InvoiceHandoversOfInvoice,
} from '../components/InvoiceHandoverOfInvoice';
import type { LinkAction } from '../components/MoreActions';
import { PrintLink } from '../components/PrintLink';
import { RowsTitle } from '../components/RowsTitle';
import { PaidShare, SettlementRelated, SettlementStanding } from '../components/Settlement';
import { closingFacts, SheetHead } from '../components/SheetHead';
import {
  LineCostCenter,
  LineName,
  LineNote,
  SheetFoot,
  SheetLines,
  LineTax,
} from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { SideNote } from '../components/SideSection';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import { UndeductedCustomerDeposits } from '../components/UndeductedDeposits';
import { taxInvoiceRecordedFact, useTaxInvoiceAction } from '../components/TaxInvoiceAction';
import type { VoidBlock } from '../components/VoidBlockedDialog';
import type { CustomerDepositDeduction, SalesInvoice, SalesInvoiceLine } from '../lib/api/client';
import { hasLeftToCancel } from '../lib/creditNoteForm';
import { formatDate } from '../lib/dates';
import { lineNumbers, uncentredLines } from '../lib/lineChecks';
import { useRecordTaxInvoice } from '../hooks/useSalesInvoices';
import { messages } from '../lib/messages';
import { hasInvoiceReceipt } from '../lib/officialReceipt';
import { paymentTermName } from '../lib/paymentTermName';
import { formatAmount, formatQuantity, isPositive } from '../lib/money';
import {
  creditNotes,
  customerDeposits,
  customerPayments,
  isPrintable,
  salesInvoices,
} from '../lib/sourceDocuments';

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
        related: (invoice) => (
          <>
            <UndeductedCustomerDeposits invoice={invoice} />
            {invoice.settlement !== undefined && (
              <SettlementRelated
                settlement={invoice.settlement}
                minorUnit={invoice.currency.minor_unit}
              />
            )}
            <InvoiceHandoversOfInvoice invoice={invoice} />
          </>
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
  const record = useRecordTaxInvoice();
  const taxInvoice = useTaxInvoiceAction(invoice, {
    permission: 'faktur_pajak.update',
    text,
    record,
    awaits: bearsPpn(invoice),
  });
  const creditNote = useCreditNoteAction(invoice);
  const copy = useCopyInvoiceAction(invoice);
  return {
    more: [
      ...taxInvoice.more,
      ...(creditNote === undefined ? [] : [creditNote]),
      ...(copy === undefined ? [] : [copy]),
    ],
    buttons: (
      <>
        {taxInvoice.button}
        {isPrintable(invoice) && (
          <PrintLink
            to="/print/sales/invoices/$salesInvoiceId"
            params={{ salesInvoiceId: invoice.id }}
          />
        )}
        {hasInvoiceReceipt(invoice) && (
          <PrintLink
            to="/print/sales/invoices/$salesInvoiceId/receipt"
            params={{ salesInvoiceId: invoice.id }}
          >
            {messages.officialReceipt.print}
          </PrintLink>
        )}
        <CreateHandoverButton invoice={invoice} />
        <CreateReceiptButton invoice={invoice} />
      </>
    ),
    dialogs: taxInvoice.dialog,
    voidBlock: paidVoidBlock(invoice, creditNote),
  };
}

function bearsPpn(invoice: SalesInvoice): boolean {
  return isPositive(invoice.total_ppn);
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
          label: invoice.deposits.length === 0 ? text.totalLabel : text.netTotalLabel,
          lead: true,
          value: (
            <Amount
              shown={formatAmount(invoice.net_total, minorUnit)}
              struck={invoice.status === 'VOIDED'}
            />
          ),
        }
      : {
          label: settlementText.outstandingLabel,
          lead: true,
          value: <Amount shown={formatAmount(settlement.outstanding, minorUnit)} />,
          note: (
            <PaidShare settlement={settlement} total={invoice.net_total} minorUnit={minorUnit} />
          ),
        };
  const due = billDueFigure(text, invoice.due_date, settlement);
  const faktur = taxInvoiceFigure(
    text,
    taxInvoice,
    invoice.status === 'POSTED' && bearsPpn(invoice),
  );
  return [lead, due, faktur];
}

/** The Faktur as a document: who it bills, its own dates and references, lines, and totals. */
function InvoiceSheet({ invoice }: { invoice: SalesInvoice }) {
  const billed = invoice.billed_customer;
  const facts = [
    { label: text.invoiceDateLabel, value: formatDate(invoice.invoice_date) },
    {
      label: messages.customers.paymentTermLabel,
      value:
        invoice.payment_term === undefined
          ? undefined
          : paymentTermName(invoice.payment_term, text),
    },
    { label: text.customerReferenceLabel, value: invoice.customer_reference },
    ...closingFacts(text, salesInvoices.label, invoice),
    taxInvoiceRecordedFact(text, invoice.tax_invoice),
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
      {invoice.deposits.length > 0 && (
        <>
          <RowsTitle>{text.depositsTitle}</RowsTitle>
          <SheetLines<CustomerDepositDeduction>
            rowKey="customer_deposit_id"
            label={text.depositsTitle}
            anchored={false}
            columns={depositColumns(invoice.currency.minor_unit)}
            dataSource={invoice.deposits}
          />
        </>
      )}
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
            ...(invoice.deposits.length === 0
              ? []
              : [
                  {
                    id: 'sales-invoice-total-deposit',
                    label: text.totalDepositLabel,
                    amount: invoice.total_deposit,
                  },
                  {
                    id: 'sales-invoice-total-deposit-ppn',
                    label: text.totalDepositPpnLabel,
                    amount: invoice.total_deposit_ppn,
                  },
                  {
                    id: 'sales-invoice-net-total',
                    label: text.netTotalLabel,
                    amount: invoice.net_total,
                  },
                ]),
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
      render: (_, line) => <LineTax line={line} text={text} minorUnit={minorUnit} />,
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

function depositColumns(minorUnit: number): TableColumnsType<CustomerDepositDeduction> {
  const money = (amount: string) => <Amount shown={formatAmount(amount, minorUnit)} />;
  return [
    {
      title: text.depositNumberLabel,
      key: 'number',
      render: (_, deposit) => (
        <Link {...customerDeposits.routes.detail(deposit.customer_deposit_id)}>
          {deposit.number}
        </Link>
      ),
    },
    {
      title: text.depositAmountLabel,
      key: 'amount',
      align: 'right',
      render: (_, deposit) => money(deposit.amount),
    },
    {
      title: text.depositPpnLabel,
      key: 'ppn',
      align: 'right',
      fixed: 'end',
      render: (_, deposit) => money(deposit.ppn_amount),
    },
  ];
}
