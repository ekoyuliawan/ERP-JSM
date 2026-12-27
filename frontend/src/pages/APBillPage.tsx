import { Link, getRouteApi } from '@tanstack/react-router';
import { WalletIcon } from '@phosphor-icons/react/dist/csr/Wallet';
import { Alert, type TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import type { KeyFigures } from '../components/DocumentSheet';
import { RowsTitle } from '../components/RowsTitle';
import { CreateVendorPaymentButton } from '../components/CreateVendorPaymentButton';
import { DocumentTotals } from '../components/DocumentTotals';
import { RelatedDocuments } from '../components/RelatedDocuments';
import { PaidShare, SettlementStanding } from '../components/Settlement';
import { closingFacts, SheetHead } from '../components/SheetHead';
import {
  LineAccount,
  LineCostCenter,
  LineNote,
  SheetFoot,
  SheetLines,
  LineTax,
} from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import {
  taxInvoiceFact,
  taxInvoiceRecordedFact,
  useTaxInvoiceAction,
} from '../components/TaxInvoiceAction';
import type { VoidBlock } from '../components/VoidBlockedDialog';
import { useRecordAPBillTaxInvoice } from '../hooks/useAPBills';
import type { APBill, APBillDeduction, APBillLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { lineNumbers, uncentredLines } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, formatQuantity, isPositive } from '../lib/money';
import { paymentTermName } from '../lib/paymentTermName';
import { apBills, vendorPayments } from '../lib/sourceDocuments';

const text = messages.apBills;
const shared = messages.documentForm;
const route = getRouteApi('/shell/purchasing/bills/$apBillId');

export function APBillPage() {
  const { apBillId } = route.useParams();
  return (
    <SourceDocumentPage
      document={apBills}
      id={apBillId}
      arrangement={{
        party: {
          label: text.vendorLabel,
          of: (bill) => shared.refLabel(bill.vendor.code, bill.vendor.name),
        },
        date: (bill) => bill.posting_date,
        lineChecks: (bill) => ({
          zeroPrice: lineNumbers(bill.lines, (line) => !isPositive(line.unit_price)),
          untaxed: lineNumbers(bill.lines, (line) => line.tax_code === undefined),
          uncentred: uncentredLines(bill.lines),
          ppnChanged: lineNumbers(bill.lines, ppnChanged),
          pph23Changed: lineNumbers(bill.lines, pph23Changed),
          pph23Individual:
            bill.billed_vendor.vendor_type === 'INDIVIDUAL'
              ? lineNumbers(bill.lines, (line) => isPositive(line.pph23_amount))
              : [],
        }),
        figures: billFigures,
        standing: (bill) =>
          bill.settlement !== undefined && <SettlementStanding status={bill.settlement.status} />,
        sheet: (bill) => <BillSheet bill={bill} />,
        related: (bill) => (
          <>
            {bill.duplicates.length > 0 && <Duplicates bill={bill} />}
            {bill.settlement !== undefined && <Payments bill={bill} />}
          </>
        ),
        useActions: useBillActions,
      }}
    />
  );
}

const ppnChanged = (line: APBillLine) => compareAmounts(line.ppn_amount, line.ppn_computed) !== 0;
const pph23Changed = (line: APBillLine) =>
  compareAmounts(line.pph23_amount, line.pph23_computed) !== 0;

/** A bill with PPN waits for the Vendor's Faktur Pajak. */
const bearsPpn = (bill: APBill) => isPositive(bill.total_ppn);

function useBillActions(bill: APBill): DocumentActions {
  const record = useRecordAPBillTaxInvoice();
  const taxInvoice = useTaxInvoiceAction(bill, {
    permission: 'vendor_tax_invoice.update',
    text,
    record,
    awaits: bearsPpn(bill),
  });
  return {
    more: taxInvoice.more,
    buttons: (
      <>
        {taxInvoice.button}
        <CreateVendorPaymentButton bill={bill} />
      </>
    ),
    dialogs: taxInvoice.dialog,
    voidBlock: paidVoidBlock(bill),
  };
}

/** A paid bill is not voided: its payments are voided first. */
function paidVoidBlock(bill: APBill): VoidBlock | undefined {
  const payments = bill.settlement?.payments ?? [];
  if (payments.length === 0) {
    return undefined;
  }
  return {
    title: text.voidPaidTitle,
    help: [text.voidPaidHelp],
    documents: payments.map((payment) => ({
      id: payment.vendor_payment_id,
      number: payment.number,
      link: vendorPayments.routes.detail(payment.vendor_payment_id),
    })),
  };
}

/** The Pembayaran Vendor that settled a posted bill, beside its sheet. */
function Payments({ bill }: { bill: APBill }) {
  const minorUnit = bill.currency.minor_unit;
  return (
    <RelatedDocuments
      title={vendorPayments.label}
      empty={text.noPayments}
      entries={(bill.settlement?.payments ?? []).map((payment) => ({
        id: payment.vendor_payment_id,
        icon: WalletIcon,
        link: vendorPayments.routes.detail(payment.vendor_payment_id),
        number: payment.number,
        detail: formatDate(payment.document_date),
        value: formatAmount(payment.settled, minorUnit),
      }))}
    />
  );
}

/**
 * What is still owed on a posted bill, or what it owes to the Vendor otherwise; when it falls due,
 * and the number on the Vendor's own invoice.
 */
function billFigures(bill: APBill): KeyFigures {
  const minorUnit = bill.currency.minor_unit;
  const { settlement } = bill;
  return [
    settlement === undefined
      ? {
          label: text.netPayableLabel,
          lead: true,
          value: (
            <Amount
              shown={formatAmount(bill.net_payable, minorUnit)}
              struck={bill.status === 'VOIDED'}
            />
          ),
        }
      : {
          label: text.outstandingLabel,
          lead: true,
          value: <Amount shown={formatAmount(settlement.outstanding, minorUnit)} />,
          note: (
            <PaidShare settlement={settlement} total={bill.net_payable} minorUnit={minorUnit} />
          ),
        },
    { label: text.dueDateLabel, value: formatDate(bill.due_date) },
    { label: text.billNumberLabel, value: bill.vendor_bill_number },
  ];
}

/** The other bills of the Vendor with the same number, which a Draf is only warned about. */
function Duplicates({ bill }: { bill: APBill }) {
  const statusText = messages.documentStatus;
  return (
    <Alert
      type="warning"
      showIcon
      title={text.duplicateTitle}
      description={
        <ul>
          {bill.duplicates.map((other) => (
            <li key={other.id}>
              <Link {...apBills.routes.detail(other.id)}>
                {text.duplicateItem(other.number ?? other.draft_code, statusText[other.status])}
              </Link>
            </li>
          ))}
        </ul>
      }
    />
  );
}

/** The bill as a document: who it is from, its own dates and number, lines, and totals. */
function BillSheet({ bill }: { bill: APBill }) {
  const vendor = bill.billed_vendor;
  const facts = [
    { label: text.billNumberLabel, value: bill.vendor_bill_number },
    { label: text.billDateLabel, value: formatDate(bill.bill_date) },
    { label: text.postingDateLabel, value: formatDate(bill.posting_date) },
    {
      label: messages.customers.paymentTermLabel,
      value: paymentTermName(vendor.payment_term, text),
    },
    ...closingFacts(text, apBills.label, bill),
    ...(bill.tax_invoice !== undefined || (bill.status === 'POSTED' && bearsPpn(bill))
      ? [taxInvoiceFact(text, bill.tax_invoice), taxInvoiceRecordedFact(text, bill.tax_invoice)]
      : []),
  ];
  return (
    <>
      <SheetHead
        facts={facts}
        party={
          <SheetParty
            label={text.billedVendorLabel}
            name={vendor.name}
            lines={[
              vendor.npwp === undefined ? text.noNpwp : `${text.billedNpwpLabel} ${vendor.npwp}`,
              ...(vendor.nitku === undefined ? [] : [`${text.billedNitkuLabel} ${vendor.nitku}`]),
            ]}
          />
        }
      />
      <SheetLines<APBillLine>
        rowKey="line_no"
        columns={lineColumns(bill.currency.minor_unit)}
        dataSource={bill.lines}
      />
      {bill.deductions.length > 0 && (
        <>
          <RowsTitle>{text.deductionsTitle}</RowsTitle>
          <SheetLines<APBillDeduction>
            rowKey="line_no"
            label={text.deductionsTitle}
            anchored={false}
            columns={deductionColumns(bill.currency.minor_unit)}
            dataSource={bill.deductions}
          />
        </>
      )}
      <SheetFoot>
        <SheetNotes label={text.notesLabel} notes={bill.notes} />
        <DocumentTotals
          minorUnit={bill.currency.minor_unit}
          rows={[
            { id: 'ap-bill-subtotal', label: text.subtotalLabel, amount: bill.subtotal },
            { id: 'ap-bill-total-dpp', label: text.totalDppLabel, amount: bill.total_dpp },
            { id: 'ap-bill-total-ppn', label: text.totalPpnLabel, amount: bill.total_ppn },
            { id: 'ap-bill-total', label: text.totalLabel, amount: bill.total, final: true },
            { id: 'ap-bill-total-pph23', label: text.totalPph23Label, amount: bill.total_pph23 },
            ...bill.deductions.map((deduction) => ({
              id: `ap-bill-deduction-${String(deduction.line_no)}`,
              label: deduction.description,
              amount: deduction.amount,
            })),
            { id: 'ap-bill-net', label: text.netPayableLabel, amount: bill.net_payable },
          ]}
        />
      </SheetFoot>
    </>
  );
}

function deductionColumns(minorUnit: number): TableColumnsType<APBillDeduction> {
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, line) => <LineAccount account={line.account} note={line.description} />,
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) => <LineCostCenter costCenter={cost_center} />,
    },
    {
      title: text.deductionAmountLabel,
      key: 'amount',
      align: 'right',
      fixed: 'end',
      render: (_, line) => <Amount shown={formatAmount(line.amount, minorUnit)} />,
    },
  ];
}

function lineColumns(minorUnit: number): TableColumnsType<APBillLine> {
  const money = (amount: string) => <Amount shown={formatAmount(amount, minorUnit)} />;
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, line) => <LineAccount account={line.account} note={line.description} />,
    },
    {
      title: text.quantityLabel,
      key: 'quantity',
      align: 'right',
      render: (_, line) => formatQuantity(line.quantity),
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
        <LineTax line={line} text={text} minorUnit={minorUnit}>
          {ppnChanged(line) && (
            <LineNote>{text.ppnDiffers(formatAmount(line.ppn_computed, minorUnit))}</LineNote>
          )}
          {!line.ppn_creditable && isPositive(line.ppn_amount) && (
            <LineNote>{text.ppnNotCredited}</LineNote>
          )}
          {(isPositive(line.pph23_amount) || pph23Changed(line)) && (
            <LineNote figure>
              <span>{text.pph23Label}</span> <span>{money(line.pph23_amount)}</span>
            </LineNote>
          )}
          {pph23Changed(line) && (
            <LineNote>{text.pph23Differs(formatAmount(line.pph23_computed, minorUnit))}</LineNote>
          )}
        </LineTax>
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
  ];
}
