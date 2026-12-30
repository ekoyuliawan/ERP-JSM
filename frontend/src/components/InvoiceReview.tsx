import { Link } from '@tanstack/react-router';
import { Button } from 'antd';
import { Fragment, type ReactNode } from 'react';

import { useSalesInvoiceReview } from '../hooks/useSalesInvoices';
import type { SalesInvoice, SalesInvoiceReview } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { goToLine } from '../lib/lineChecks';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, formatQuantity } from '../lib/money';
import { customerDeposits, salesInvoices, documentPage } from '../lib/sourceDocuments';
import { type DocumentReview, LineList, noReview } from './DocumentChecks';
import styles from './DocumentChecks.module.css';
import { DocumentNumber } from './DocumentNumber';

const text = messages.documentChecks;

/** How many prices, and invoices with one No. PO, are written out before the rest is counted. */
const namedPrices = 5;
const namedInvoices = 3;

/** The notes of the server about a Diajukan invoice, as Perlu diperiksa writes them. */
export function useInvoiceReview(invoice: SalesInvoice): DocumentReview {
  const submitted = invoice.status === 'SUBMITTED';
  const { data, isError, refetch } = useSalesInvoiceReview(invoice.id, invoice.version, submitted);
  if (!submitted) {
    return noReview;
  }
  if (data === undefined) {
    return isError
      ? { ...noReview, retry: () => void refetch() }
      : { ...noReview, pending: text.pending };
  }
  return {
    notes: notesOf(data, invoice.currency.minor_unit),
    passed: [
      // "14 Apr 2026" without its day.
      ...(data.period_open
        ? [text.periodOpen(formatDate(invoice.invoice_date).replace(/^\d+ /, ''))]
        : []),
      ...(data.customer_npwp_recorded ? [text.npwpRecorded] : []),
    ],
  };
}

function notesOf(review: SalesInvoiceReview, minorUnit: number): DocumentReview['notes'] {
  const { duplicates, po_used: used, price_differences: prices } = review;
  const rest = prices.slice(namedPrices);
  return [
    ...(duplicates.length > 0
      ? [
          {
            key: 'duplicate',
            isUrgent: true,
            note: (
              <Note title={text.duplicate}>
                {text.duplicateHelp} <Invoices invoices={duplicates} />.
              </Note>
            ),
          },
        ]
      : []),
    ...review.deposit_tax_differences.map((difference) => ({
      key: `deposit-${difference.customer_deposit_id}-${difference.line_tax_code}`,
      note: <DepositTaxNote difference={difference} />,
    })),
    ...(review.po_missing_usual
      ? [{ key: 'po-missing', note: <Note title={text.poMissing}>{text.poMissingHelp}</Note> }]
      : []),
    ...(used.length > 0
      ? [
          {
            key: 'po-used',
            isMinor: true,
            note: (
              <Note title={text.poUsed}>
                {text.poUsedHelp} <Invoices invoices={used} />.
              </Note>
            ),
          },
        ]
      : []),
    ...prices.slice(0, namedPrices).map((difference) => ({
      key: `price-${String(difference.line_no)}`,
      note: <PriceNote difference={difference} minorUnit={minorUnit} />,
    })),
    ...(rest.length > 0
      ? [
          {
            key: 'prices',
            note: <LineList label={text.morePrices} numbers={rest.map(({ line_no }) => line_no)} />,
          },
        ]
      : []),
  ];
}

/** What is odd, and under it what it is compared with. */
function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      {title}
      <span className={styles.detail}>{children}</span>
    </>
  );
}

function PriceNote({
  difference,
  minorUnit,
}: {
  difference: SalesInvoiceReview['price_differences'][number];
  minorUnit: number;
}) {
  const { item_name: item, line_no: line, last_price: last, percent, invoice } = difference;
  const up = compareAmounts(difference.unit_price, last) > 0;
  let title = text.priceDiffers(item);
  if (percent !== undefined) {
    // "-3.9" as "3,9%": the word says which way.
    const change = formatQuantity(percent.replace('-', ''));
    const said = change === '0' ? text.underTenth : text.percent(change);
    title = up ? text.priceUp(item, said) : text.priceDown(item, said);
  }
  return (
    <Note title={title}>
      {text.lastWas(formatAmount(last, minorUnit))} <Invoice invoice={invoice} />{' '}
      <span className={styles.lineRef}>
        (
        <Button
          type="link"
          className={styles.line ?? ''}
          onClick={() => {
            goToLine(line);
          }}
        >
          {text.line(line)}
        </Button>
        ).
      </span>
    </Note>
  );
}

function DepositTaxNote({
  difference,
}: {
  difference: SalesInvoiceReview['deposit_tax_differences'][number];
}) {
  const { customer_deposit_id: id, number, tax_code: code } = difference;
  return (
    <Note title={text.depositTax}>
      <DocumentNumber page={documentPage(customerDeposits, id)}>{number}</DocumentNumber>{' '}
      {text.depositTaxCode(code)}{' '}
      <LineList label={text.lineTaxCode(difference.line_tax_code)} numbers={difference.line_nos} />.{' '}
      {text.depositTaxEffect}
    </Note>
  );
}

type Reviewed = SalesInvoiceReview['duplicates'][number];

function Invoice({ invoice }: { invoice: Reviewed }) {
  return <Link {...salesInvoices.routes.detail(invoice.id)}>{invoice.code}</Link>;
}

/** "INV/a, INV/b dan 2 faktur lain", each number a way to it. */
function Invoices({ invoices }: { invoices: readonly Reviewed[] }) {
  const more = invoices.length - namedInvoices;
  return (
    <>
      {invoices.slice(0, namedInvoices).map((invoice, index) => (
        <Fragment key={invoice.id}>
          {index > 0 && ', '}
          <Invoice invoice={invoice} />
        </Fragment>
      ))}
      {more > 0 && ` ${text.andMore(more)}`}
    </>
  );
}
