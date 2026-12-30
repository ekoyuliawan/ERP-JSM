import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { UndeductedDeposits } from '../components/UndeductedDeposits';
import {
  billFacts,
  BillSettlement,
  BillSheetDetails,
  BillTax,
  BillTaxInvoiceRow,
  billVoidWarning,
  BillWarnings,
  pph23Changed,
  ppnChanged,
  useBillActions,
} from '../components/BillDetailParts';
import { DocumentTotals } from '../components/DocumentTotals';
import { RowsTitle } from '../components/RowsTitle';
import { SettlementStanding } from '../components/Settlement';
import {
  LineAccount,
  LineCostCenter,
  LineNote,
  SheetFoot,
  SheetLines,
} from '../components/SheetLines';
import { SheetNotes } from '../components/SheetParty';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import { useRecordAPBillTaxInvoice } from '../hooks/useAPBills';
import type { APBill, APBillDeduction, APBillDeposit, APBillLine } from '../lib/api/client';
import { lineNumbers, uncentredLines } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import {
  formatAmount,
  formatQuantity,
  isPositive,
  shownAmount,
  subtractAmounts,
} from '../lib/money';
import { apBills, vendorDeposits, documentPage } from '../lib/sourceDocuments';
import { DocumentNumber } from '../components/DocumentNumber';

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
          zeroPrice: lineNumbers(
            bill.lines,
            (line) => line.unit_price !== undefined && !isPositive(line.unit_price),
          ),
          untaxed: lineNumbers(bill.lines, (line) => line.tax_code === undefined),
          uncentred: uncentredLines(bill.lines),
          ppnChanged: lineNumbers(bill.lines, ppnChanged),
          pph23Changed: lineNumbers(bill.lines, pph23Changed),
          pph23Individual:
            bill.billed_vendor.vendor_type === 'INDIVIDUAL'
              ? lineNumbers(bill.lines, (line) => isPositive(line.pph23_amount ?? '0'))
              : [],
        }),
        facts: (bill) => billFacts(bill, text, undefined, totalsProvisional(bill)),
        incomplete: (bill) => bill.provisional,
        standing: (bill) =>
          bill.settlement !== undefined && <SettlementStanding status={bill.settlement.status} />,
        sheet: (bill) => <BillSheet bill={bill} />,
        warnings: (bill) => (
          <>
            <UndeductedDeposits bill={bill} />
            <BillWarnings bill={bill} text={text} />
          </>
        ),
        settlement: (bill) => <BillSettlement bill={bill} text={text} />,
        related: (bill) => <BillTaxInvoiceRow bill={bill} text={text} bearsPpn={bearsPpn(bill)} />,
        voidWarning: billVoidWarning,
        useActions: useAPBillActions,
      }}
    />
  );
}

/** Whether its totals leave something out: no line yet, or one that is incomplete. */
function totalsProvisional(bill: APBill): boolean {
  return (
    bill.provisional &&
    (bill.lines.length === 0 ||
      bill.lines.some((line) => line.incomplete) ||
      bill.deductions.some((deduction) => deduction.incomplete))
  );
}

/** A bill with PPN waits for the Vendor's Faktur Pajak. */
const bearsPpn = (bill: APBill) => isPositive(bill.total_ppn);

function useAPBillActions(bill: APBill): DocumentActions {
  const record = useRecordAPBillTaxInvoice();
  return useBillActions(bill, {
    text,
    record,
    bearsPpn: bearsPpn(bill),
    pay: { ap_bill_id: bill.id },
  });
}

/** The bill as a document: who it is from, its own dates and number, lines, and totals. */
function BillSheet({ bill }: { bill: APBill }) {
  const provisional = totalsProvisional(bill);
  return (
    <>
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
      {bill.deposits.length > 0 && (
        <>
          <RowsTitle>{text.depositsTitle}</RowsTitle>
          <SheetLines<APBillDeposit>
            rowKey="vendor_deposit_id"
            label={text.depositsTitle}
            anchored={false}
            columns={depositColumns(bill.currency.minor_unit)}
            dataSource={bill.deposits}
          />
        </>
      )}
      <SheetFoot
        notes={<SheetNotes label={text.notesLabel} notes={bill.notes} />}
        details={
          <BillSheetDetails
            bill={bill}
            text={text}
            label={apBills.label}
            discounted
            numbered={false}
          />
        }
      >
        <DocumentTotals
          minorUnit={bill.currency.minor_unit}
          rows={[
            { id: 'ap-bill-subtotal', label: text.subtotalLabel, amount: bill.subtotal },
            { id: 'ap-bill-total-dpp', label: text.totalDppLabel, amount: bill.total_dpp },
            { id: 'ap-bill-total-ppn', label: text.totalPpnLabel, amount: bill.total_ppn },
            {
              id: 'ap-bill-total',
              label: provisional ? shared.provisionalTotalLabel : text.totalLabel,
              amount: bill.total,
              final: true,
            },
            {
              id: 'ap-bill-total-pph23',
              label: text.totalPph23Label,
              // Net of what the deposits already withheld, so every row under the Total comes off it.
              amount: subtractAmounts(bill.total_pph23, bill.total_deposit_pph23),
            },
            // An incomplete Baris pengurang is in no total.
            ...bill.deductions.flatMap(({ line_no, description, amount, incomplete }) =>
              incomplete || amount === undefined
                ? []
                : [{ id: `ap-bill-deduction-${String(line_no)}`, label: description, amount }],
            ),
            ...(bill.deposits.length === 0
              ? []
              : [
                  {
                    id: 'ap-bill-total-deposit',
                    label: text.totalDepositLabel,
                    amount: bill.total_deposit,
                  },
                  {
                    id: 'ap-bill-total-deposit-ppn',
                    label: text.totalDepositPpnLabel,
                    amount: bill.total_deposit_ppn,
                  },
                ]),
            {
              id: 'ap-bill-net',
              label: provisional ? text.provisionalNetPayableLabel : text.netPayableLabel,
              amount: bill.net_payable,
            },
          ]}
        />
      </SheetFoot>
    </>
  );
}

function depositColumns(minorUnit: number): TableColumnsType<APBillDeposit> {
  const money = (amount: string) => <Amount shown={formatAmount(amount, minorUnit)} />;
  return [
    {
      title: text.depositNumberLabel,
      key: 'number',
      render: (_, deposit) => (
        <DocumentNumber page={documentPage(vendorDeposits, deposit.vendor_deposit_id)}>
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
      render: (_, deposit) => money(deposit.ppn_amount),
    },
    {
      title: text.depositPph23Label,
      key: 'pph23',
      align: 'right',
      fixed: 'end',
      render: (_, deposit) => money(deposit.pph23_amount),
    },
  ];
}

function deductionColumns(minorUnit: number): TableColumnsType<APBillDeduction> {
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, line) => (
        <>
          <LineAccount account={line.account} note={line.description || '–'} />
          {line.incomplete && <LineNote>{shared.incompleteLabel}</LineNote>}
        </>
      ),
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
      render: (_, line) => <Amount shown={shownAmount(line.amount, minorUnit)} />,
    },
  ];
}

function lineColumns(minorUnit: number): TableColumnsType<APBillLine> {
  const money = (amount: string | undefined) => <Amount shown={shownAmount(amount, minorUnit)} />;
  return [
    { title: shared.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.accountLabel,
      key: 'account',
      render: (_, line) => (
        <>
          <LineAccount account={line.account} note={line.description || '–'} />
          {line.incomplete && <LineNote>{shared.incompleteLabel}</LineNote>}
        </>
      ),
    },
    {
      title: text.quantityLabel,
      key: 'quantity',
      align: 'right',
      render: (_, line) => (line.quantity === undefined ? '–' : formatQuantity(line.quantity)),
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
      render: (_, line) => <BillTax value={line} text={text} minorUnit={minorUnit} />,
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
