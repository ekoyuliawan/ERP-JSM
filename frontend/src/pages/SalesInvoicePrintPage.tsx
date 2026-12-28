import { getRouteApi } from '@tanstack/react-router';
import { Flex, Table, type TableColumnsType, theme } from 'antd';
import type { ReactNode } from 'react';

import { CompanySignature } from '../components/CompanySignature';
import { PrintedName, PrintedPage } from '../components/PrintedPage';
import {
  PrintedSourceDocument,
  PrintedTotals,
  VoidedStamp,
} from '../components/PrintedSourceDocument';
import type { Me, SalesInvoice, SalesInvoiceLine } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, formatQuantity } from '../lib/money';
import { percentText } from '../lib/paymentTermForm';
import { spellsRupiah } from '../lib/salesInvoicePrint';
import { salesInvoices } from '../lib/sourceDocuments';
import { terbilangRupiah } from '../lib/terbilang';

const text = messages.salesInvoicePrint;
const route = getRouteApi('/print/sales/invoices/$salesInvoiceId');

export function SalesInvoicePrintPage() {
  const { salesInvoiceId } = route.useParams();
  return (
    <PrintedSourceDocument document={salesInvoices} id={salesInvoiceId} text={text}>
      {(invoice, company) => <PrintedInvoice invoice={invoice} company={company} />}
    </PrintedSourceDocument>
  );
}

function lineColumns(minorUnit: number): TableColumnsType<SalesInvoiceLine> {
  return [
    { title: text.lineNumberLabel, dataIndex: 'line_no', key: 'no' },
    {
      title: text.itemLabel,
      key: 'item',
      render: (_, { item }) => <PrintedName>{text.itemRef(item.code, item.name)}</PrintedName>,
    },
    {
      title: text.descriptionLabel,
      key: 'description',
      render: (_, { description }) => <PrintedName>{description}</PrintedName>,
    },
    {
      title: text.quantityLabel,
      key: 'quantity',
      align: 'right',
      render: (_, { quantity }) => formatQuantity(quantity),
    },
    { title: text.unitLabel, dataIndex: 'unit', key: 'unit' },
    {
      title: text.unitPriceLabel,
      key: 'unit-price',
      align: 'right',
      render: (_, { unit_price }) => formatAmount(unit_price, minorUnit),
    },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, { amount }) => formatAmount(amount, minorUnit),
    },
  ];
}

interface PrintedSectionProps {
  id: string;
  title: string;
  children: ReactNode;
}

/** A titled block of the printed invoice, named by its title for assistive technology. */
function PrintedSection({ id, title, children }: PrintedSectionProps) {
  const { token } = theme.useToken();
  return (
    <section aria-labelledby={id} style={{ marginTop: token.marginLG, maxWidth: '100%' }}>
      <h2
        id={id}
        style={{ fontSize: token.fontSize, fontWeight: token.fontWeightStrong, margin: 0 }}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

interface PrintedInvoiceProps {
  invoice: SalesInvoice;
  company: Me['company'];
}

/** The Faktur Penjualan as sent to the Customer: A4 portrait, from the posted invoice. */
function PrintedInvoice({ invoice, company }: PrintedInvoiceProps) {
  const { token } = theme.useToken();
  const minorUnit = invoice.currency.minor_unit;
  const billed = invoice.billed_customer;
  const term = invoice.payment_term;
  // The discount the Customer earns by paying early, with the last date it applies.
  const discount =
    term?.discount_percent === undefined || term.discount_deadline === undefined
      ? undefined
      : { percent: term.discount_percent, deadline: term.discount_deadline };
  const heading = [
    { label: text.numberLabel, value: invoice.number ?? invoice.draft_code },
    { label: text.dateLabel, value: formatDate(invoice.invoice_date) },
    { label: text.dueDateLabel, value: formatDate(invoice.due_date) },
    ...(invoice.customer_reference === undefined
      ? []
      : [{ label: text.customerReferenceLabel, value: invoice.customer_reference }]),
    ...(invoice.tax_invoice === undefined
      ? []
      : [
          {
            label: text.taxInvoiceLabel,
            value: text.taxInvoice(
              invoice.tax_invoice.number,
              formatDate(invoice.tax_invoice.date),
            ),
          },
        ]),
  ];
  const totals = [
    { label: text.subtotalLabel, amount: invoice.subtotal },
    { label: text.totalDppLabel, amount: invoice.total_dpp },
    { label: text.totalPpnLabel, amount: invoice.total_ppn },
    { label: text.totalLabel, amount: invoice.total },
    ...invoice.deposits.flatMap((deposit) => [
      { label: text.depositDeducted(deposit.number), amount: deposit.amount },
      { label: text.depositPpnDeducted(deposit.number), amount: deposit.ppn_amount },
    ]),
    ...(invoice.deposits.length === 0
      ? []
      : [{ label: text.netTotalLabel, amount: invoice.net_total }]),
  ];
  return (
    <PrintedPage orientation="portrait" company={company}>
      <Flex justify="space-between" align="start" gap={token.marginLG}>
        <div style={{ flexShrink: 0 }}>
          <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>
          {invoice.status === 'VOIDED' && <VoidedStamp>{text.voided}</VoidedStamp>}
        </div>
        <dl
          style={{
            display: 'grid',
            gridTemplateColumns: 'auto auto',
            columnGap: token.marginSM,
            margin: 0,
          }}
        >
          {heading.map(({ label, value }) => (
            <div key={label} style={{ display: 'contents' }}>
              <dt>{label}</dt>
              <dd style={{ margin: 0 }}>{value}</dd>
            </div>
          ))}
        </dl>
      </Flex>
      {discount !== undefined && (
        <p style={{ margin: `${String(token.marginXS)}px 0 0`, textAlign: 'right' }}>
          {text.earlyDiscount(percentText(discount.percent), formatDate(discount.deadline))}
        </p>
      )}
      {billed !== undefined && (
        <PrintedSection id="printed-invoice-billed-to" title={text.billedToTitle}>
          <div>{billed.name}</div>
          <div style={{ whiteSpace: 'pre-line' }}>{billed.billing_address}</div>
          {billed.npwp !== undefined && <div>{text.npwp(billed.npwp)}</div>}
          {billed.nitku !== undefined && <div>{text.nitku(billed.nitku)}</div>}
        </PrintedSection>
      )}
      <Table<SalesInvoiceLine>
        rowKey="line_no"
        columns={lineColumns(minorUnit)}
        dataSource={invoice.lines}
        pagination={false}
        style={{ marginTop: token.marginLG }}
      />
      <PrintedTotals
        id="printed-invoice-totals"
        title={text.totalsTitle}
        rows={totals}
        minorUnit={minorUnit}
      />
      {spellsRupiah(invoice) && (
        <p style={{ marginTop: token.marginMD, fontStyle: 'italic' }}>
          {text.inWords(terbilangRupiah(invoice.net_total))}
        </p>
      )}
      {company.payment_instructions !== undefined && (
        <PrintedSection id="printed-invoice-payment" title={text.paymentInstructionsTitle}>
          <div style={{ whiteSpace: 'pre-line' }}>{company.payment_instructions}</div>
        </PrintedSection>
      )}
      <CompanySignature company={company} date={invoice.invoice_date} />
    </PrintedPage>
  );
}
