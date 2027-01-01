import { getRouteApi } from '@tanstack/react-router';
import { ConfigProvider, Table, type TableColumnsType, theme } from 'antd';

import { PrintedBill } from '../components/PrintedBill';
import { wholeClass } from '../components/pageTable';
import { PrintedName } from '../components/PrintedPage';
import { PrintedSourceDocument } from '../components/PrintedSourceDocument';
import type { Me, SalesInvoice, SalesInvoiceLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatQuantity, shownAmount } from '../lib/money';
import { percentText } from '../lib/paymentTermForm';
import { servicePeriodText } from '../lib/servicePeriod';
import { ppnCollectedRows } from '../lib/printedPpnCollected';
import { salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoicePrint;
const route = getRouteApi('/print/sales/invoices/$salesInvoiceId');

export function SalesInvoicePrintPage() {
  const { salesInvoiceId } = route.useParams();
  return <SalesInvoicePrint id={salesInvoiceId} />;
}

/** The print of one document, on its own or among several. */
export function SalesInvoicePrint({ id }: { id: string }) {
  return (
    <PrintedSourceDocument document={salesInvoices} id={id} text={text}>
      {(invoice, company) => <PrintedInvoice invoice={invoice} company={company} />}
    </PrintedSourceDocument>
  );
}

/** `apart` stands between two amounts, which would otherwise read as one. */
function lineColumns(minorUnit: number, apart: number): TableColumnsType<SalesInvoiceLine> {
  const roomy = () => ({ style: { paddingInline: apart } });
  return [
    { title: text.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.itemLabel,
      key: 'item',
      // Takes what the figures leave, so that the name and the Deskripsi keep to a line each.
      width: '100%',
      // Only a posted invoice is printed, whose lines are complete. A Deskripsi that only says the
      // name again is left out: twice over, it doubled the height of every row.
      render: (_, { item, description }) =>
        item !== undefined && (
          <PrintedName>
            <div>{text.itemRef(item.code, item.name)}</div>
            {description.trim() !== item.name.trim() && <div>{description}</div>}
          </PrintedName>
        ),
    },
    {
      title: text.quantityLabel,
      key: 'quantity',
      align: 'right',
      render: (_, { quantity }) => quantity !== undefined && formatQuantity(quantity),
    },
    {
      title: text.unitLabel,
      key: 'unit',
      // An ordinary one, such as Orang per bulan, keeps to its line; a very long one turns.
      render: (_, { unit }) => (
        <span className={unit !== undefined && unit.length <= 16 ? wholeClass : undefined}>
          {unit}
        </span>
      ),
    },
    {
      title: text.unitPriceLabel,
      key: 'unit-price',
      align: 'right',
      // On one line, as every other column's name: a wrapped one makes the whole row two lines high.
      onHeaderCell: () => ({ style: { whiteSpace: 'nowrap', paddingInline: apart } }),
      onCell: roomy,
      render: (_, { unit_price }) => shownAmount(unit_price, minorUnit),
    },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      onHeaderCell: roomy,
      onCell: roomy,
      render: (_, { amount }) => shownAmount(amount, minorUnit),
    },
  ];
}

interface PrintedInvoiceProps {
  invoice: SalesInvoice;
  company: Me['company'];
}

/** The Faktur Penjualan as sent to the Customer: A4 portrait, from the posted invoice. */
function PrintedInvoice({ invoice, company }: PrintedInvoiceProps) {
  const { token } = theme.useToken();
  const minorUnit = invoice.currency.minor_unit;
  const term = invoice.payment_term;
  // The discount the Customer earns by paying early, with the last date it applies.
  const discount =
    term?.discount_percent === undefined || term.discount_deadline === undefined
      ? undefined
      : { percent: term.discount_percent, deadline: term.discount_deadline };
  const collected = ppnCollectedRows(invoice);
  const period = servicePeriodText(invoice);
  const about = [
    ...(invoice.subject === undefined
      ? []
      : [{ label: text.subjectLabel, value: invoice.subject }]),
    ...(period === undefined ? [] : [{ label: text.periodLabel, value: period }]),
  ];
  // Something is taken off the Total, so what is to be paid stands on its own row.
  const reduced = invoice.deposits.length > 0 || collected.length > 0;
  const totals = [
    { label: text.subtotalLabel, amount: invoice.subtotal },
    { label: text.totalDppLabel, amount: invoice.total_dpp },
    { label: text.totalPpnLabel, amount: invoice.total_ppn },
    { label: text.totalLabel, amount: invoice.total, due: !reduced },
    ...invoice.deposits.flatMap((deposit) => [
      { label: text.depositDeducted(deposit.number), amount: deposit.amount },
      { label: text.depositPpnDeducted(deposit.number), amount: deposit.ppn_amount },
    ]),
    ...collected,
    ...(reduced ? [{ label: text.netTotalLabel, amount: invoice.net_total, due: true }] : []),
  ];
  return (
    <PrintedBill
      bill={invoice}
      company={company}
      title={text.title}
      runningTitle={text.runningTitle}
      about={about}
      voidedLabel={text.voided}
      note={
        discount && text.earlyDiscount(percentText(discount.percent), formatDate(discount.deadline))
      }
      totalsTitle={text.totalsTitle}
      totals={totals}
      amountDue={invoice.net_total}
    >
      {/* Six columns on paper held upright: less beside the narrow ones leaves the name its line. */}
      <ConfigProvider theme={{ components: { Table: { cellPaddingInlineSM: token.paddingXXS } } }}>
        <Table<SalesInvoiceLine>
          rowKey="line_no"
          columns={lineColumns(minorUnit, token.paddingXS)}
          dataSource={invoice.lines}
          pagination={false}
          style={{ marginTop: token.margin }}
        />
      </ConfigProvider>
    </PrintedBill>
  );
}
