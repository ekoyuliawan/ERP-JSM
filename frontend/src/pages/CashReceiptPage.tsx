import { getRouteApi } from '@tanstack/react-router';

import { cashMovementBody, cashMovementFields } from '../components/CashMovementDetail';
import { PrintLink } from '../components/PrintLink';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CashReceipt } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashReceipts, isPrintable } from '../lib/sourceDocuments';

const text = messages.cashReceipts;
const route = getRouteApi('/shell/cash-bank/receipts/$cashReceiptId');

export function CashReceiptPage() {
  const { cashReceiptId } = route.useParams();
  return (
    <SourceDocumentPage
      document={cashReceipts}
      id={cashReceiptId}
      fields={cashMovementFields<CashReceipt>(text, { label: text.payerLabel, of: (r) => r.payer })}
      body={cashMovementBody(text)}
      links={(receipt) =>
        isPrintable(receipt) && (
          <PrintLink
            to="/print/cash-bank/receipts/$cashReceiptId"
            params={{ cashReceiptId: receipt.id }}
          />
        )
      }
    />
  );
}
