import { getRouteApi } from '@tanstack/react-router';

import { PrintedCashMovementVoucher } from '../components/PrintedCashMovementVoucher';
import { PrintedSourceDocument } from '../components/PrintedSourceDocument';
import type { CashDisbursement } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashDisbursements } from '../lib/sourceDocuments';

const text = messages.cashDisbursementPrint;
const route = getRouteApi('/print/cash-bank/disbursements/$cashDisbursementId');
const signers = [text.preparedBy, text.approvedBy, text.receivedBy];
const payee = {
  label: text.payeeLabel,
  of: (disbursement: CashDisbursement) => disbursement.payee,
};

export function CashDisbursementPrintPage() {
  const { cashDisbursementId } = route.useParams();
  return <CashDisbursementPrint id={cashDisbursementId} />;
}

/** The print of one document, on its own or among several. */
export function CashDisbursementPrint({ id }: { id: string }) {
  return (
    <PrintedSourceDocument document={cashDisbursements} id={id} text={text}>
      {(disbursement, company) => (
        <PrintedCashMovementVoucher
          movement={disbursement}
          company={company}
          text={text}
          counterparty={payee}
          signers={signers}
          approver={text.approvedBy}
        />
      )}
    </PrintedSourceDocument>
  );
}
