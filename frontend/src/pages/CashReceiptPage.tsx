import { getRouteApi } from '@tanstack/react-router';

import { cashMovementArrangement } from '../components/CashMovementDetail';
import { PrintLink } from '../components/PrintLink';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CashReceipt } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashReceipts } from '../lib/sourceDocuments';

const text = messages.cashReceipts;
const route = getRouteApi('/shell/cash-bank/receipts/$cashReceiptId');

export function CashReceiptPage() {
  const { cashReceiptId } = route.useParams();
  return (
    <SourceDocumentPage
      document={cashReceipts}
      id={cashReceiptId}
      arrangement={cashMovementArrangement<CashReceipt>(
        text,
        cashReceipts.label,
        { label: text.payerLabel, of: (receipt) => receipt.payer },
        (receipt) => (
          <PrintLink
            to="/print/cash-bank/receipts/$cashReceiptId"
            params={{ cashReceiptId: receipt.id }}
          />
        ),
      )}
    />
  );
}
