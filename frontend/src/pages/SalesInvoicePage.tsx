import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { ButtonLink } from '../components/ButtonLink';
import { useCopyInvoiceAction } from '../components/CopyInvoiceAction';
import { useCreditNoteAction } from '../components/CreditNoteAction';
import { CreateReceiptButton } from '../components/CreateReceiptButton';
import { amountFigure, type DocumentFacts } from '../components/DocumentSheet';
import { billDueFigure } from '../components/BillFigures';
import { DocumentTotals } from '../components/DocumentTotals';
import { EstimatedPph23 } from '../components/EstimatedPph23';
import { InvoiceHandoversOfInvoice } from '../components/InvoiceHandoverOfInvoice';
import type { LinkAction } from '../components/MoreActions';
import { PrintLink } from '../components/PrintLink';
import { RowsTitle } from '../components/RowsTitle';
import { ReceiptRow } from '../components/ReceiptRow';
import {
  SettlementCreditNotes,
  SettlementPayments,
  SettlementStanding,
} from '../components/Settlement';
import { closingFacts, SheetDetails } from '../components/SheetDetails';
import {
  LineCode,
  LineCostCenter,
  LineItemCode,
  LineName,
  LineNote,
  LineSpill,
  LineText,
  PaperOnly,
  SheetFoot,
  SheetLines,
  LineTax,
} from '../components/SheetLines';
import { BilledCustomerParty, SheetNotes } from '../components/SheetParty';
import { SideCard, SideNote } from '../components/SideSection';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import { UndeductedCustomerDeposits } from '../components/UndeductedDeposits';
import { TaxInvoiceRow, useTaxInvoiceAction } from '../components/TaxInvoiceAction';
import type { VoidBlock } from '../components/VoidBlockedDialog';
import type { CustomerDepositDeduction, SalesInvoice, SalesInvoiceLine } from '../lib/api/client';
import { hasLeftToCancel } from '../lib/creditNoteForm';
import { useInvoiceReview } from '../components/InvoiceReview';
import { formatDate } from '../lib/dates';
import { lineNumbers, uncentredLines } from '../lib/lineChecks';
import { useRecordTaxInvoice } from '../hooks/useSalesInvoices';
import { messages } from '../lib/messages';
import type { TaxInvoiceLateness } from '../lib/taxInvoiceForm';
import { hasInvoiceReceipt } from '../lib/officialReceipt';
import { paymentTermName } from '../lib/paymentTermName';
import { servicePeriodText } from '../lib/servicePeriod';
import { fakturPajakCode } from '../lib/vatCollector';
import { formatAmount, formatQuantity, isPositive, shownAmount } from '../lib/money';
import {
  creditNotes,
  customerDeposits,
  customerPayments,
  isPrintable,
  salesInvoices,
  documentPage,
} from '../lib/sourceDocuments';
import { DocumentNumber } from '../components/DocumentNumber';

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
          about: (invoice) => [
            { label: text.subjectLabel, value: invoice.subject },
            { label: text.servicePeriodLabel, value: servicePeriodText(invoice) },
          ],
        },
        date: (invoice) => invoice.invoice_date,
        lineChecks: (invoice) => ({
          zeroPrice: lineNumbers(invoice.lines, (line) => !isPositive(line.unit_price ?? '0')),
          untaxed: lineNumbers(invoice.lines, (line) => line.tax_code === undefined),
          uncentred: uncentredLines(invoice.lines),
        }),
        useReview: useInvoiceReview,
        standing: (invoice) =>
          invoice.settlement !== undefined && (
            <SettlementStanding status={invoice.settlement.status} />
          ),
        facts: invoiceFacts,
        incomplete: (invoice) => invoice.provisional,
        sheet: (invoice) => <InvoiceSheet invoice={invoice} />,
        warnings: (invoice) => <UndeductedCustomerDeposits invoice={invoice} />,
        settlement: (invoice) => <InvoiceSettlement invoice={invoice} />,
        related: (invoice) => (
          <>
            <TaxInvoiceRow
              text={text}
              taxInvoice={invoice.tax_invoice}
              awaited={invoice.status === 'POSTED' && bearsPpn(invoice)}
              lateness={invoice.status === 'VOIDED' ? undefined : invoiceLateness(invoice)}
            />
            {invoice.settlement !== undefined && (
              <SettlementCreditNotes
                settlement={invoice.settlement}
                minorUnit={invoice.currency.minor_unit}
              />
            )}
            <InvoiceHandoversOfInvoice invoice={invoice} />
            {hasInvoiceReceipt(invoice) && (
              <ReceiptRow
                to="/print/sales/invoices/$salesInvoiceId/receipt"
                params={{ salesInvoiceId: invoice.id }}
              />
            )}
          </>
        ),
        voidWarning: (invoice) =>
          invoice.tax_invoice && messages.taxInvoiceVoid.issued(invoice.tax_invoice.number),
        useActions: useInvoiceActions,
      }}
    />
  );
}

/** What settled it, with the PPh 23 expected to be withheld; the estimate alone before Posting. */
function InvoiceSettlement({ invoice }: { invoice: SalesInvoice }) {
  const minorUnit = invoice.currency.minor_unit;
  const estimate = invoice.estimated_pph23 !== undefined && (
    <SideNote>
      <EstimatedPph23 amount={invoice.estimated_pph23} minorUnit={minorUnit} />
    </SideNote>
  );
  if (invoice.settlement === undefined) {
    return estimate === false ? null : <SideCard>{estimate}</SideCard>;
  }
  return (
    <SettlementPayments
      settlement={invoice.settlement}
      total={invoice.net_total}
      minorUnit={minorUnit}
      foot={estimate}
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
    lateness: invoiceLateness(invoice),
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
        <CreateReceiptButton invoice={invoice} />
      </>
    ),
    dialogs: taxInvoice.dialog,
    voidBlock: paidVoidBlock(invoice, creditNote),
  };
}

/** A Faktur Pajak is late counted from the invoice date, the only date of the service held. */
function invoiceLateness(invoice: SalesInvoice): TaxInvoiceLateness {
  return { since: invoice.invoice_date, late: text.taxInvoiceLate, lapsed: text.taxInvoiceLapsed };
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
        page: documentPage(customerPayments, payment.customer_payment_id),
      })),
      ...notes.map((note) => ({
        id: note.credit_note_id,
        number: note.number,
        page: documentPage(creditNotes, note.credit_note_id),
      })),
    ],
    action: creditNote !== undefined && (
      <ButtonLink {...creditNote.link} primary>
        {creditNote.label}
      </ButtonLink>
    ),
  };
}

/** What its Total, or with `net` its Tagihan bersih, is called: provisional while incomplete. */
function totalLabel({ provisional }: SalesInvoice, net: boolean): string {
  if (net) {
    return provisional ? shared.provisionalNetTotalLabel : text.netTotalLabel;
  }
  return provisional ? shared.provisionalTotalLabel : text.totalLabel;
}

/** Its dates, No. PO, and Total; once posted, what it still owes. */
function invoiceFacts(invoice: SalesInvoice): DocumentFacts {
  const { settlement } = invoice;
  const minorUnit = invoice.currency.minor_unit;
  const reduced = invoice.deposits.length > 0 || invoice.ppn_collected_by_customer;
  return [
    { label: text.invoiceDateLabel, value: formatDate(invoice.invoice_date) },
    billDueFigure(text, invoice.due_date, settlement),
    settlement !== undefined || invoice.payment_term === undefined
      ? undefined
      : {
          label: messages.customers.paymentTermLabel,
          value: paymentTermName(invoice.payment_term, text),
        },
    invoice.customer_reference === undefined
      ? undefined
      : { label: text.customerReferenceLabel, value: invoice.customer_reference },
    {
      ...amountFigure(totalLabel(invoice, reduced), invoice.net_total, invoice),
      lead: true,
    },
    settlement === undefined
      ? undefined
      : {
          label: settlementText.outstandingLabel,
          money: true,
          value: <Amount shown={formatAmount(settlement.outstanding, minorUnit)} />,
        },
  ];
}

/** What the strip of facts leaves out of the Faktur, then its lines and totals. */
function InvoiceSheet({ invoice }: { invoice: SalesInvoice }) {
  const facts = [
    {
      label: messages.customers.paymentTermLabel,
      // Before Posting the strip has it.
      value:
        invoice.settlement === undefined || invoice.payment_term === undefined
          ? undefined
          : paymentTermName(invoice.payment_term, text),
    },
    {
      label: text.fakturCodeLabel,
      value: invoice.ppn_collected_by_customer ? fakturPajakCode(invoice.vat_collector) : undefined,
    },
    ...closingFacts(text, salesInvoices.label, invoice),
  ];
  return (
    <>
      <SheetLines<SalesInvoiceLine>
        rowKey="line_no"
        columns={lineColumns(invoice.currency.minor_unit)}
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
      <SheetFoot
        notes={<SheetNotes label={text.notesLabel} notes={invoice.notes} />}
        details={
          <SheetDetails
            facts={facts}
            party={<BilledCustomerParty billed={invoice.billed_customer} text={text} />}
          />
        }
      >
        <DocumentTotals
          minorUnit={invoice.currency.minor_unit}
          rows={[
            { id: 'sales-invoice-subtotal', label: text.subtotalLabel, amount: invoice.subtotal },
            { id: 'sales-invoice-total-dpp', label: text.totalDppLabel, amount: invoice.total_dpp },
            { id: 'sales-invoice-total-ppn', label: text.totalPpnLabel, amount: invoice.total_ppn },
            {
              id: 'sales-invoice-total',
              label: totalLabel(invoice, false),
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
                ]),
            ...(invoice.ppn_collected_by_customer
              ? [
                  {
                    id: 'sales-invoice-ppn-collected',
                    label: text.ppnCollectedLabel,
                    amount: invoice.ppn_collected,
                  },
                ]
              : []),
            ...(invoice.deposits.length === 0 && !invoice.ppn_collected_by_customer
              ? []
              : [
                  {
                    id: 'sales-invoice-net-total',
                    label: totalLabel(invoice, true),
                    amount: invoice.net_total,
                  },
                ]),
          ]}
        />
      </SheetFoot>
    </>
  );
}

/**
 * A line's Barang/Jasa, and under it its code, always in sight as people match a line by it (#834),
 * with the Deskripsi, or with the Akun where the Deskripsi only says the name again; the Akun then
 * comes with the name. That second row reaches under Kuantitas and Harga satuan, so the code does
 * not leave the words beside it less room, and no row gets taller.
 */
function InvoiceLineName({ line }: { line: SalesInvoiceLine }) {
  const { item, description, revenue_account: revenue } = line;
  const account =
    revenue === undefined
      ? undefined
      : `${text.revenueAccountLabel}: ${shared.refLabel(revenue.code, revenue.name)}`;
  const repeats = description === item?.name;
  const other = description !== '' && !repeats;
  const coded = (words: string) => (item === undefined ? words : `${item.code} · ${words}`);
  const shown = (words: string) => (
    <>
      {item !== undefined && (
        <>
          <LineItemCode>{item.code}</LineItemCode>
          {' · '}
        </>
      )}
      <span>{words}</span>
    </>
  );
  return (
    <LineName>
      <LineText
        text={item?.name ?? '–'}
        also={other && account !== undefined ? [account] : undefined}
      />
      {/* Paper has the Deskripsi of every line. */}
      {repeats && <PaperOnly>{description}</PaperOnly>}
      {other && (
        <LineText row="second" text={coded(description)} reaches>
          {shown(description)}
        </LineText>
      )}
      {/* Without its label, so the Akun itself is read in a narrow column. */}
      {!other && account !== undefined && revenue !== undefined && (
        <LineText row="second" text={coded(account)} more reaches>
          {shown(shared.refLabel(revenue.code, revenue.name))}
        </LineText>
      )}
      {!other && account === undefined && item !== undefined && (
        <LineText row="second" text={item.code} />
      )}
      {line.incomplete && <LineNote>{shared.incompleteLabel}</LineNote>}
    </LineName>
  );
}

function lineColumns(minorUnit: number): TableColumnsType<SalesInvoiceLine> {
  const money = (amount: string | undefined) => <Amount shown={shownAmount(amount, minorUnit)} />;
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.itemLabel,
      key: 'item',
      render: (_, line) => <InvoiceLineName line={line} />,
    },
    {
      title: text.quantityLabel,
      key: 'quantity',
      align: 'right',
      render: (_, line) =>
        line.quantity === undefined ? (
          '–'
        ) : (
          <LineCode>
            <span>{formatQuantity(line.quantity)}</span> <span>{line.unit}</span>
          </LineCode>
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
      // Under the amount, what a Nota Kredit cancelled of it: a column of its own would take the
      // room of the line's name (#823).
      render: (_, line) => (
        <>
          {money(line.amount)}
          {isPositive(line.cancelled) && (
            <LineSpill>{text.cancelledLine(formatAmount(line.cancelled, minorUnit))}</LineSpill>
          )}
        </>
      ),
    },
  ];
}

function depositColumns(minorUnit: number): TableColumnsType<CustomerDepositDeduction> {
  const money = (amount: string) => <Amount shown={formatAmount(amount, minorUnit)} />;
  return [
    {
      title: text.depositNumberLabel,
      key: 'number',
      render: (_, deposit) => (
        <DocumentNumber page={documentPage(customerDeposits, deposit.customer_deposit_id)}>
          {deposit.number}
        </DocumentNumber>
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
