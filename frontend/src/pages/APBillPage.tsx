import { Link, getRouteApi } from '@tanstack/react-router';
import { Alert, Typography, type TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import type { KeyFigures } from '../components/DocumentSheet';
import { DocumentTotals } from '../components/DocumentTotals';
import { closingFacts, SheetHead } from '../components/SheetHead';
import {
  LineAccount,
  LineCode,
  LineCostCenter,
  LineNote,
  SheetFoot,
  SheetLines,
} from '../components/SheetLines';
import { SheetNotes, SheetParty } from '../components/SheetParty';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { APBill, APBillLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { lineNumbers, uncentredLines } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import { formatAmount, formatQuantity, isPositive } from '../lib/money';
import { apBills } from '../lib/sourceDocuments';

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
        }),
        figures: billFigures,
        sheet: (bill) => <BillSheet bill={bill} />,
        related: (bill) => bill.duplicates.length > 0 && <Duplicates bill={bill} />,
      }}
    />
  );
}

/** What is owed to the Vendor, when it falls due, and the number on the Vendor's own invoice. */
function billFigures(bill: APBill): KeyFigures {
  const minorUnit = bill.currency.minor_unit;
  return [
    {
      label: text.netPayableLabel,
      lead: true,
      value: (
        <Amount
          shown={formatAmount(bill.net_payable, minorUnit)}
          struck={bill.status === 'VOIDED'}
        />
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

/** "Net 30", or with its discount for paying early "2/10 n/30". */
function termText({ net_days, discount_percent, discount_days }: PaymentTerm): string {
  return discount_percent === undefined || discount_days === undefined
    ? text.paymentTermNet(net_days)
    : text.paymentTermDiscount(formatQuantity(discount_percent), discount_days, net_days);
}

type PaymentTerm = APBill['billed_vendor']['payment_term'];

/** The bill as a document: who it is from, its own dates and number, lines, and totals. */
function BillSheet({ bill }: { bill: APBill }) {
  const vendor = bill.billed_vendor;
  const facts = [
    { label: text.billNumberLabel, value: bill.vendor_bill_number },
    { label: text.billDateLabel, value: formatDate(bill.bill_date) },
    { label: text.postingDateLabel, value: formatDate(bill.posting_date) },
    { label: messages.customers.paymentTermLabel, value: termText(vendor.payment_term) },
    ...closingFacts(text, apBills.label, bill),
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
            { id: 'ap-bill-net', label: text.netPayableLabel, amount: bill.net_payable },
          ]}
        />
      </SheetFoot>
    </>
  );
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
        <>
          <LineCode>{line.tax_code === undefined ? text.noTax : line.tax_code.code}</LineCode>
          {line.tax_code !== undefined && <LineNote>{line.tax_code.name}</LineNote>}
          <LineNote figure>
            <span>{text.dppLabel}</span> <span>{money(line.dpp_amount)}</span>
          </LineNote>
          <LineNote figure>
            <span>{text.ppnLabel}</span> <span>{money(line.ppn_amount)}</span>
          </LineNote>
          {isPositive(line.pph23_amount) && (
            <LineNote figure>
              <Typography.Text type="secondary">{text.pph23Label}</Typography.Text>{' '}
              <span>{money(line.pph23_amount)}</span>
            </LineNote>
          )}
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
  ];
}
