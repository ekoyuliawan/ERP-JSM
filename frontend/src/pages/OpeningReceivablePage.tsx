import { getRouteApi } from '@tanstack/react-router';
import type { TableColumnsType } from 'antd';

import { Amount } from '../components/Amount';
import { isSettling, openingFacts, OpeningSheet } from '../components/OpeningBalanceSheet';
import { OldDocumentPayments } from '../components/Settlement';
import { closingFacts } from '../components/SheetDetails';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { OpeningReceivable, OpeningReceivableLine } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { customerPayments, openingReceivables } from '../lib/sourceDocuments';

const text = messages.openingReceivables;
const settlementText = messages.settlement;
const route = getRouteApi('/shell/sales/opening-receivables/$openingReceivableId');

export function OpeningReceivablePage() {
  const { openingReceivableId } = route.useParams();
  return (
    <SourceDocumentPage
      document={openingReceivables}
      id={openingReceivableId}
      arrangement={{
        date: (document) => document.document_date,
        facts: (document) => openingFacts(document, text, settlementText.outstandingLabel),
        sheet: (document) => <OpeningReceivableSheet document={document} />,
        settlement: (document) => isSettling(document) && <Receipts document={document} />,
      }}
    />
  );
}

/** The Penerimaan Pelanggan that settled its old invoices. */
function Receipts({ document }: { document: OpeningReceivable }) {
  return (
    <OldDocumentPayments
      title={messages.customerPayments.title}
      empty={settlementText.noOldInvoicePayments}
      document={customerPayments}
      minorUnit={document.currency.minor_unit}
      lines={document.lines.map((line) => ({
        line_no: line.line_no,
        number: line.invoice_number,
        payments: (line.settlement?.payments ?? []).map((payment) => ({
          ...payment,
          id: payment.customer_payment_id,
        })),
        waiting: (line.settlement?.pending_payments ?? []).map((pending) => ({
          ...pending,
          id: pending.customer_payment_id,
        })),
      }))}
    />
  );
}

/** The Saldo Awal as a document: its date, each old invoice still owed, and their total. */
function OpeningReceivableSheet({ document }: { document: OpeningReceivable }) {
  return (
    <OpeningSheet<OpeningReceivableLine>
      document={document}
      facts={closingFacts(text, openingReceivables.label, document)}
      text={text}
      currentLabel={settlementText.outstandingLabel}
      totalId="opening-receivable-total"
      party={{ title: text.customerLabel, of: (line) => line.customer }}
      old={{
        numberTitle: text.invoiceNumberLabel,
        dateTitle: text.invoiceDateLabel,
        number: (line) => line.invoice_number,
        date: (line) => line.invoice_date,
      }}
      more={pph23Columns(document.currency.minor_unit)}
    />
  );
}

/** The Estimasi PPh 23 each old invoice was carried with. */
function pph23Columns(minorUnit: number): TableColumnsType<OpeningReceivableLine> {
  return [
    {
      title: text.pph23Label,
      key: 'pph23',
      align: 'right',
      render: (_, line) => <Amount shown={formatAmount(line.estimated_pph23, minorUnit)} />,
    },
  ];
}
