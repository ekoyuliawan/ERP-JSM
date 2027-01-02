import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { billDueFigure } from '../components/BillFigures';
import { CreateReceiptButton } from '../components/CreateReceiptButton';
import { amountFigure, type DocumentFacts } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { EstimatedPph23 } from '../components/EstimatedPph23';
import { InvoiceHandoversOfInvoice } from '../components/InvoiceHandoverOfInvoice';
import { PrintLink } from '../components/PrintLink';
import { RelatedDocuments } from '../components/RelatedDocuments';
import { ReceiptRow } from '../components/ReceiptRow';
import { SettlementPayments, SettlementStanding } from '../components/Settlement';
import { closingFacts, SheetDetails } from '../components/SheetDetails';
import {
  LineName,
  LineNote,
  LineText,
  LineTax,
  SheetFoot,
  SheetLines,
} from '../components/SheetLines';
import { BilledCustomerParty, SheetNotes } from '../components/SheetParty';
import { SideCard, SideNote } from '../components/SideSection';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import { TaxInvoiceRow, useTaxInvoiceAction } from '../components/TaxInvoiceAction';
import type { VoidBlock } from '../components/VoidBlockedDialog';
import { useRecordCustomerDepositTaxInvoice } from '../hooks/useCustomerDeposits';
import type { CustomerDeposit } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import type { TaxInvoiceLateness } from '../lib/taxInvoiceForm';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, shownAmount } from '../lib/money';
import { paymentTermName } from '../lib/paymentTermName';
import {
  customerDeposits,
  customerPayments,
  salesInvoices,
  documentPage,
} from '../lib/sourceDocuments';
import { fakturPajakCode } from '../lib/vatCollector';

const text = messages.customerDeposits;
const shared = messages.documentForm;
const route = getRouteApi('/shell/sales/deposits/$customerDepositId');

export function CustomerDepositPage() {
  const { customerDepositId } = route.useParams();
  return (
    <SourceDocumentPage
      document={customerDeposits}
      id={customerDepositId}
      arrangement={{
        party: {
          label: text.customerLabel,
          of: (deposit) => shared.refLabel(deposit.customer.code, deposit.customer.name),
        },
        date: (deposit) => deposit.invoice_date,
        facts: depositFacts,
        standing: (deposit) =>
          deposit.settlement !== undefined && (
            <SettlementStanding status={deposit.settlement.status} />
          ),
        incomplete: (deposit) => deposit.provisional,
        sheet: (deposit) => <DepositSheet deposit={deposit} />,
        settlement: (deposit) => <DepositSettlement deposit={deposit} />,
        related: (deposit) => (
          <>
            <TaxInvoiceRow
              text={text}
              taxInvoice={deposit.tax_invoice}
              awaited={deposit.status === 'POSTED' && bearsPpn(deposit)}
              lateness={deposit.status === 'VOIDED' ? undefined : depositLateness(deposit)}
            />
            <Uses deposit={deposit} />
            <InvoiceHandoversOfInvoice invoice={deposit} />
            {deposit.settlement !== undefined && (
              <ReceiptRow
                to="/print/sales/deposits/$customerDepositId/receipt"
                params={{ customerDepositId: deposit.id }}
              />
            )}
          </>
        ),
        voidWarning: (deposit) =>
          deposit.tax_invoice && messages.taxInvoiceVoid.issued(deposit.tax_invoice.number),
        useActions: useDepositActions,
      }}
    />
  );
}

/** What settled it, with the PPh 23 expected to be withheld; the estimate alone before Posting. */
function DepositSettlement({ deposit }: { deposit: CustomerDeposit }) {
  const minorUnit = deposit.currency.minor_unit;
  const estimate = deposit.estimated_pph23 !== undefined && (
    <SideNote>
      <EstimatedPph23 amount={deposit.estimated_pph23} minorUnit={minorUnit} />
    </SideNote>
  );
  if (deposit.settlement === undefined) {
    return estimate === false ? null : <SideCard>{estimate}</SideCard>;
  }
  return (
    <SettlementPayments
      settlement={deposit.settlement}
      total={deposit.net_total}
      minorUnit={minorUnit}
      noPayments={text.noPayments}
      foot={estimate}
    />
  );
}

/** A Faktur Pajak of an Uang Muka is late counted from the day money first came in. */
function depositLateness({ settlement }: CustomerDeposit): TaxInvoiceLateness {
  const received = settlement?.payments.map((payment) => payment.document_date) ?? [];
  return {
    // API dates sort as text.
    since: received.toSorted()[0],
    late: text.taxInvoiceLate,
    lapsed: text.taxInvoiceLapsed,
  };
}

function bearsPpn(deposit: CustomerDeposit): boolean {
  return isPositive(deposit.ppn_amount ?? '0');
}

function useDepositActions(deposit: CustomerDeposit): DocumentActions {
  const record = useRecordCustomerDepositTaxInvoice();
  const taxInvoice = useTaxInvoiceAction(deposit, {
    permission: 'faktur_pajak.update',
    text,
    record,
    awaits: bearsPpn(deposit),
    lateness: depositLateness(deposit),
  });
  return {
    more: taxInvoice.more,
    buttons: (
      <>
        {(deposit.status === 'POSTED' || deposit.status === 'VOIDED') && (
          <PrintLink
            to="/print/sales/deposits/$customerDepositId"
            params={{ customerDepositId: deposit.id }}
          />
        )}
        {taxInvoice.button}
        <CreateReceiptButton deposit={deposit} />
      </>
    ),
    dialogs: taxInvoice.dialog,
    voidBlock: paidVoidBlock(deposit),
  };
}

/**
 * A received Uang Muka is not voided: its receipts are voided first, and before them the invoices
 * that deduct it.
 */
function paidVoidBlock({ settlement, balance }: CustomerDeposit): VoidBlock | undefined {
  const payments = settlement?.payments ?? [];
  const uses = balance?.uses ?? [];
  if (payments.length === 0) {
    return undefined;
  }
  return {
    title: text.voidPaidTitle,
    help: [text.voidPaidHelp, ...(uses.length === 0 ? [] : [text.voidUsedHelp])],
    documents: [
      ...payments.map((payment) => ({
        id: payment.customer_payment_id,
        number: payment.number,
        page: documentPage(customerPayments, payment.customer_payment_id),
      })),
      ...uses.map((use) => ({
        id: use.sales_invoice_id,
        number: use.number,
        page: documentPage(salesInvoices, use.sales_invoice_id),
      })),
    ],
  };
}

/** The Faktur Penjualan that deducted the Uang Muka, beside its sheet. */
function Uses({ deposit }: { deposit: CustomerDeposit }) {
  const { balance, currency } = deposit;
  if (balance === undefined) {
    return null;
  }
  return (
    <RelatedDocuments
      title={text.usesTitle}
      empty={text.noUses}
      entries={balance.uses.map((use) => ({
        id: use.sales_invoice_id,
        page: documentPage(salesInvoices, use.sales_invoice_id),
        number: use.number,
        detail: formatDate(use.invoice_date),
        value: formatAmount(use.amount, currency.minor_unit),
      }))}
    />
  );
}

/** Its dates, No. PO, and Total; once posted, what it still owes or what is left of it. */
function depositFacts(deposit: CustomerDeposit): DocumentFacts {
  const minorUnit = deposit.currency.minor_unit;
  const { settlement, balance } = deposit;
  // Once it is received in full the due date no longer matters, and what is left of it does.
  const spent = balance !== undefined && settlement?.status === 'PAID';
  const money = (label: string, amount: string) => ({
    label,
    money: true,
    value: <Amount shown={formatAmount(amount, minorUnit)} />,
  });
  return [
    { label: text.invoiceDateLabel, value: formatDate(deposit.invoice_date) },
    spent ? undefined : billDueFigure(text, deposit.due_date, settlement),
    settlement !== undefined || deposit.payment_term === undefined
      ? undefined
      : {
          label: messages.customers.paymentTermLabel,
          value: paymentTermName(deposit.payment_term, text),
        },
    deposit.customer_reference === undefined
      ? undefined
      : { label: text.customerReferenceLabel, value: deposit.customer_reference },
    {
      ...amountFigure(
        deposit.ppn_collected_by_customer ? text.netTotalLabel : totalLabel(deposit),
        deposit.net_total,
        deposit,
      ),
      lead: true,
    },
    spent
      ? money(text.depositRemainingLabel, balance.remaining)
      : settlement === undefined
        ? undefined
        : money(text.outstandingLabel, settlement.outstanding),
  ];
}

/** Provisional while the Draf is incomplete. */
function totalLabel({ provisional }: CustomerDeposit): string {
  return provisional ? shared.provisionalTotalLabel : text.totalLabel;
}

/** What the strip of facts leaves out of the Uang Muka, then its value and totals. */
function DepositSheet({ deposit }: { deposit: CustomerDeposit }) {
  const minorUnit = deposit.currency.minor_unit;
  const facts = [
    {
      label: messages.customers.paymentTermLabel,
      value:
        deposit.settlement === undefined || deposit.payment_term === undefined
          ? undefined
          : paymentTermName(deposit.payment_term, text),
    },
    {
      label: text.fakturCodeLabel,
      value: deposit.ppn_collected_by_customer ? fakturPajakCode(deposit.vat_collector) : undefined,
    },
    ...closingFacts(text, customerDeposits.label, deposit),
  ];
  return (
    <>
      <SheetLines<CustomerDeposit>
        rowKey="id"
        anchored={false}
        label={customerDeposits.label}
        columns={valueColumns(minorUnit)}
        dataSource={[deposit]}
      />
      <SheetFoot
        notes={<SheetNotes label={text.notesLabel} notes={deposit.notes} />}
        details={
          <SheetDetails
            facts={facts}
            party={<BilledCustomerParty billed={deposit.billed_customer} text={text} />}
          />
        }
      >
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            // A provisional one counts nothing yet, and a Nominal of 0 beside the one typed would
            // read as lost.
            ...(deposit.provisional
              ? []
              : [
                  {
                    id: 'customer-deposit-amount',
                    label: text.amountLabel,
                    amount: deposit.amount ?? '0',
                  },
                ]),
            {
              id: 'customer-deposit-dpp',
              label: text.totalDppLabel,
              amount: deposit.dpp_amount ?? '0',
            },
            {
              id: 'customer-deposit-ppn',
              label: text.totalPpnLabel,
              amount: deposit.ppn_amount ?? '0',
            },
            {
              id: 'customer-deposit-total',
              label: totalLabel(deposit),
              amount: deposit.total,
              final: true,
            },
            ...(deposit.ppn_collected_by_customer
              ? [
                  {
                    id: 'customer-deposit-ppn-collected',
                    label: text.ppnCollectedLabel,
                    amount: deposit.ppn_collected,
                  },
                  {
                    id: 'customer-deposit-net-total',
                    label: text.netTotalLabel,
                    amount: deposit.net_total,
                  },
                ]
              : []),
          ]}
        />
      </SheetFoot>
    </>
  );
}

function valueColumns(minorUnit: number): TableColumnsType<CustomerDeposit> {
  return [
    {
      title: text.descriptionLabel,
      key: 'description',
      render: (_, deposit) => (
        <>
          <LineName>
            <LineText text={deposit.description === '' ? '–' : deposit.description} />
          </LineName>
          {deposit.provisional && <LineNote>{shared.incompleteLabel}</LineNote>}
        </>
      ),
    },
    {
      title: text.taxCodeLabel,
      key: 'tax-code',
      render: (_, deposit) => <LineTax line={deposit} text={text} minorUnit={minorUnit} />,
    },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      fixed: 'end',
      render: (_, deposit) => <Amount shown={shownAmount(deposit.amount, minorUnit)} />,
    },
  ];
}
