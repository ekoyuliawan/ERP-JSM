import { getRouteApi } from '@tanstack/react-router';

import { PrintedCashMovementVoucher } from '../components/PrintedCashMovementVoucher';
import { PrintedSourceDocument } from '../components/PrintedSourceDocument';
import type { CashReceipt } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashReceipts } from '../lib/sourceDocuments';

const text = messages.cashReceiptPrint;
const route = getRouteApi('/print/cash-bank/receipts/$cashReceiptId');
const signers = [text.preparedBy, text.approvedBy, text.depositedBy, text.receivedBy];
const payer = { label: text.payerLabel, of: (receipt: CashReceipt) => receipt.payer };

export function CashReceiptPrintPage() {
  const { cashReceiptId } = route.useParams();
  return (
    <PrintedSourceDocument document={cashReceipts} id={cashReceiptId} text={text}>
      {(receipt, company) => (
        <PrintedCashMovementVoucher
          movement={receipt}
          company={company}
          text={text}
          counterparty={payer}
          signers={signers}
        />
      )}
    </PrintedSourceDocument>
  );
}
