import { Flex, theme } from 'antd';
import type { ReactNode } from 'react';

import type { CustomerDeposit, Me, SalesInvoice } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { spellsRupiah } from '../lib/salesInvoicePrint';
import { terbilangRupiah } from '../lib/terbilang';
import { CompanySignature } from './CompanySignature';
import { PrintedPage } from './PrintedPage';
import { PrintedTotals, VoidedStamp } from './PrintedSourceDocument';

const text = messages.salesInvoicePrint;

interface PrintedBillProps {
  bill: SalesInvoice | CustomerDeposit;
  company: Me['company'];
  title: string;
  voidedLabel: string;
  /** A line under the heading, to the right, such as an early payment discount. */
  note?: string | undefined;
  /** What is billed: a table of its lines. */
  children: ReactNode;
  totalsTitle: string;
  totals: readonly { label: string; amount: string }[];
  /** The amount the Terbilang spells; only an IDR bill has one. */
  amountDue: string;
}

/**
 * A bill as sent to the Customer, A4 portrait: the Faktur Penjualan and the Faktur Uang Muka share
 * its heading, billed party, totals, Terbilang, payment instructions, and signature.
 */
export function PrintedBill(props: PrintedBillProps) {
  const { bill, company, amountDue, note } = props;
  const { token } = theme.useToken();
  const billed = bill.billed_customer;
  const heading = [
    { label: text.numberLabel, value: bill.number ?? bill.draft_code },
    { label: text.dateLabel, value: formatDate(bill.invoice_date) },
    { label: text.dueDateLabel, value: formatDate(bill.due_date) },
    ...(bill.customer_reference === undefined
      ? []
      : [{ label: text.customerReferenceLabel, value: bill.customer_reference }]),
    ...(bill.tax_invoice === undefined
      ? []
      : [
          {
            label: text.taxInvoiceLabel,
            value: text.taxInvoice(bill.tax_invoice.number, formatDate(bill.tax_invoice.date)),
          },
        ]),
  ];
  return (
    <PrintedPage orientation="portrait" company={company}>
      <Flex justify="space-between" align="start" gap={token.marginLG}>
        <div style={{ flexShrink: 0 }}>
          <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{props.title}</h1>
          {bill.status === 'VOIDED' && <VoidedStamp>{props.voidedLabel}</VoidedStamp>}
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
      {note !== undefined && (
        <p style={{ margin: `${String(token.marginXS)}px 0 0`, textAlign: 'right' }}>{note}</p>
      )}
      {billed !== undefined && (
        <PrintedSection id="printed-bill-billed-to" title={text.billedToTitle}>
          <div>{billed.name}</div>
          <div style={{ whiteSpace: 'pre-line' }}>{billed.billing_address}</div>
          {billed.npwp !== undefined && <div>{text.npwp(billed.npwp)}</div>}
          {billed.nitku !== undefined && <div>{text.nitku(billed.nitku)}</div>}
        </PrintedSection>
      )}
      {props.children}
      <PrintedTotals
        id="printed-bill-totals"
        title={props.totalsTitle}
        rows={props.totals}
        minorUnit={bill.currency.minor_unit}
      />
      {spellsRupiah(bill) && (
        <p style={{ marginTop: token.marginMD, fontStyle: 'italic' }}>
          {text.inWords(terbilangRupiah(amountDue))}
        </p>
      )}
      {company.payment_instructions !== undefined && (
        <PrintedSection id="printed-bill-payment" title={text.paymentInstructionsTitle}>
          <div style={{ whiteSpace: 'pre-line' }}>{company.payment_instructions}</div>
        </PrintedSection>
      )}
      <CompanySignature company={company} date={bill.invoice_date} />
    </PrintedPage>
  );
}

interface PrintedSectionProps {
  id: string;
  title: string;
  children: ReactNode;
}

/** A titled block of the printed bill, named by its title for assistive technology. */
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
