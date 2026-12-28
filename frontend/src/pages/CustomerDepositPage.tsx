import { ReceiptIcon } from '@phosphor-icons/react/dist/csr/Receipt';
import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { billDueFigure, taxInvoiceFigure } from '../components/BillFigures';
import { CreateReceiptButton } from '../components/CreateReceiptButton';
import type { KeyFigure, KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { EstimatedPph23 } from '../components/EstimatedPph23';
import {
  CreateHandoverButton,
  InvoiceHandoversOfInvoice,
} from '../components/InvoiceHandoverOfInvoice';
import { PrintLink } from '../components/PrintLink';
import { RelatedDocuments } from '../components/RelatedDocuments';
import { PaidShare, SettlementRelated, SettlementStanding } from '../components/Settlement';
import { closingFacts, SheetHead } from '../components/SheetHead';
import { LineTax, SheetFoot, SheetLines } from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { SideNote } from '../components/SideSection';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import { taxInvoiceRecordedFact, useTaxInvoiceAction } from '../components/TaxInvoiceAction';
import type { VoidBlock } from '../components/VoidBlockedDialog';
import { useRecordCustomerDepositTaxInvoice } from '../hooks/useCustomerDeposits';
import type { CustomerDeposit } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, isPositive } from '../lib/money';
import { paymentTermName } from '../lib/paymentTermName';
import { customerDeposits, customerPayments, salesInvoices } from '../lib/sourceDocuments';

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
        figures: depositFigures,
        standing: (deposit) =>
          deposit.settlement !== undefined && (
            <SettlementStanding status={deposit.settlement.status} />
          ),
        sheet: (deposit) => <DepositSheet deposit={deposit} />,
        related: (deposit) => (
          <>
            {deposit.settlement !== undefined && (
              <SettlementRelated
                settlement={deposit.settlement}
                minorUnit={deposit.currency.minor_unit}
                creditable={false}
                noPayments={text.noPayments}
              />
            )}
            <Uses deposit={deposit} />
            <InvoiceHandoversOfInvoice invoice={deposit} />
          </>
        ),
        afterTrail: (deposit) =>
          deposit.estimated_pph23 !== undefined && (
            <SideNote>
              <EstimatedPph23
                amount={deposit.estimated_pph23}
                minorUnit={deposit.currency.minor_unit}
              />
            </SideNote>
          ),
        useActions: useDepositActions,
      }}
    />
  );
}

function useDepositActions(deposit: CustomerDeposit): DocumentActions {
  const record = useRecordCustomerDepositTaxInvoice();
  const taxInvoice = useTaxInvoiceAction(deposit, {
    permission: 'faktur_pajak.update',
    text,
    record,
    awaits: isPositive(deposit.ppn_amount),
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
        {deposit.settlement !== undefined && (
          <PrintLink
            to="/print/sales/deposits/$customerDepositId/receipt"
            params={{ customerDepositId: deposit.id }}
          >
            {messages.officialReceipt.print}
          </PrintLink>
        )}
        {taxInvoice.button}
        <CreateHandoverButton invoice={deposit} />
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
        link: customerPayments.routes.detail(payment.customer_payment_id),
      })),
      ...uses.map((use) => ({
        id: use.sales_invoice_id,
        number: use.number,
        link: salesInvoices.routes.detail(use.sales_invoice_id),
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
        icon: ReceiptIcon,
        link: salesInvoices.routes.detail(use.sales_invoice_id),
        number: use.number,
        detail: formatDate(use.invoice_date),
        value: formatAmount(use.amount, currency.minor_unit),
      }))}
    />
  );
}

/** What it still owes once posted, its Total before; when it falls due; and its Faktur Pajak. */
function depositFigures(deposit: CustomerDeposit): KeyFigures {
  const minorUnit = deposit.currency.minor_unit;
  const { settlement, tax_invoice: taxInvoice } = deposit;
  const lead: KeyFigure =
    settlement === undefined
      ? {
          label: text.totalLabel,
          lead: true,
          value: (
            <Amount
              shown={formatAmount(deposit.total, minorUnit)}
              struck={deposit.status === 'VOIDED'}
            />
          ),
        }
      : {
          label: text.outstandingLabel,
          lead: true,
          value: <Amount shown={formatAmount(settlement.outstanding, minorUnit)} />,
          note: <PaidShare settlement={settlement} total={deposit.total} minorUnit={minorUnit} />,
        };
  // Once it is received in full the due date no longer matters, and what is left of it does.
  const due =
    deposit.balance !== undefined && settlement?.status === 'PAID'
      ? {
          label: text.depositRemainingLabel,
          value: <Amount shown={formatAmount(deposit.balance.remaining, minorUnit)} />,
        }
      : billDueFigure(text, deposit.due_date, settlement);
  const faktur = taxInvoiceFigure(
    text,
    taxInvoice,
    deposit.status === 'POSTED' && isPositive(deposit.ppn_amount),
  );
  return [lead, due, faktur];
}

/** The Uang Muka as a document: who it bills, its own dates and references, its value and totals. */
function DepositSheet({ deposit }: { deposit: CustomerDeposit }) {
  const billed = deposit.billed_customer;
  const minorUnit = deposit.currency.minor_unit;
  const facts = [
    { label: text.invoiceDateLabel, value: formatDate(deposit.invoice_date) },
    {
      label: messages.customers.paymentTermLabel,
      value:
        deposit.payment_term === undefined
          ? undefined
          : paymentTermName(deposit.payment_term, text),
    },
    { label: text.customerReferenceLabel, value: deposit.customer_reference },
    ...closingFacts(text, customerDeposits.label, deposit),
    taxInvoiceRecordedFact(text, deposit.tax_invoice),
  ];
  return (
    <>
      <SheetHead
        facts={facts}
        party={
          billed === undefined ? (
            <SheetParty label={text.customerLabel} name={deposit.customer.name} />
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
      <SheetLines<CustomerDeposit>
        rowKey="id"
        anchored={false}
        label={customerDeposits.label}
        columns={valueColumns(minorUnit)}
        dataSource={[deposit]}
      />
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={deposit.notes} />
        <DocumentTotals
          minorUnit={minorUnit}
          rows={[
            { id: 'customer-deposit-amount', label: text.amountLabel, amount: deposit.amount },
            { id: 'customer-deposit-dpp', label: text.totalDppLabel, amount: deposit.dpp_amount },
            { id: 'customer-deposit-ppn', label: text.totalPpnLabel, amount: deposit.ppn_amount },
            {
              id: 'customer-deposit-total',
              label: text.totalLabel,
              amount: deposit.total,
              final: true,
            },
          ]}
        />
      </SheetFoot>
    </>
  );
}

function valueColumns(minorUnit: number): TableColumnsType<CustomerDeposit> {
  return [
    { title: text.descriptionLabel, dataIndex: 'description', key: 'description' },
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
      render: (_, deposit) => <Amount shown={formatAmount(deposit.amount, minorUnit)} />,
    },
  ];
}
