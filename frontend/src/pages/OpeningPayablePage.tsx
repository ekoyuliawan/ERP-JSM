import { getRouteApi } from '@tanstack/react-router';

import { isSettling, openingFacts, OpeningSheet } from '../components/OpeningBalanceSheet';
import { OldDocumentPayments } from '../components/Settlement';
import { closingFacts } from '../components/SheetDetails';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { OpeningPayable, OpeningPayableLine } from '../lib/api/client';
import { messages } from '../lib/messages';
import { openingPayables, vendorPayments } from '../lib/sourceDocuments';

const text = messages.openingPayables;
const route = getRouteApi('/shell/purchasing/opening-payables/$openingPayableId');

export function OpeningPayablePage() {
  const { openingPayableId } = route.useParams();
  return (
    <SourceDocumentPage
      document={openingPayables}
      id={openingPayableId}
      arrangement={{
        date: (document) => document.document_date,
        facts: (document) => openingFacts(document, text, text.currentLabel),
        sheet: (document) => <OpeningPayableSheet document={document} />,
        settlement: (document) => isSettling(document) && <Payments document={document} />,
      }}
    />
  );
}

/** The Pembayaran Vendor that settled its old bills. */
function Payments({ document }: { document: OpeningPayable }) {
  return (
    <OldDocumentPayments
      title={messages.vendorPayments.title}
      empty={messages.settlement.noOldBillPayments}
      document={vendorPayments}
      minorUnit={document.currency.minor_unit}
      lines={document.lines.map((line) => ({
        line_no: line.line_no,
        number: line.vendor_bill_number,
        payments: (line.settlement?.payments ?? []).map((payment) => ({
          ...payment,
          id: payment.vendor_payment_id,
        })),
        waiting: (line.settlement?.pending_payments ?? []).map((pending) => ({
          ...pending,
          id: pending.vendor_payment_id,
        })),
      }))}
    />
  );
}

/** The Saldo Awal as a document: its date, each old bill still owed, and their total. */
function OpeningPayableSheet({ document }: { document: OpeningPayable }) {
  return (
    <OpeningSheet<OpeningPayableLine>
      document={document}
      facts={closingFacts(text, openingPayables.label, document)}
      text={text}
      currentLabel={text.currentLabel}
      totalId="opening-payable-total"
      party={{ title: text.vendorLabel, of: (line) => line.vendor }}
      old={{
        numberTitle: text.billNumberLabel,
        dateTitle: text.billDateLabel,
        number: (line) => line.vendor_bill_number,
        date: (line) => line.bill_date,
      }}
    />
  );
}
