import { getRouteApi } from '@tanstack/react-router';

import { cashMovementArrangement } from '../components/CashMovementDetail';
import { PrintLink } from '../components/PrintLink';
import { type DocumentActions, SourceDocumentPage } from '../components/SourceDocumentPage';
import type { CashDisbursement } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashDisbursements, isPrintable } from '../lib/sourceDocuments';

const text = messages.cashDisbursements;
const route = getRouteApi('/shell/cash-bank/disbursements/$cashDisbursementId');

export function CashDisbursementPage() {
  const { cashDisbursementId } = route.useParams();
  return (
    <SourceDocumentPage
      document={cashDisbursements}
      id={cashDisbursementId}
      arrangement={{
        ...cashMovementArrangement<CashDisbursement>(text, cashDisbursements.label, {
          label: text.payeeLabel,
          of: (disbursement) => disbursement.payee,
        }),
        useActions: useDisbursementActions,
      }}
    />
  );
}

function useDisbursementActions(disbursement: CashDisbursement): DocumentActions {
  return {
    more: [],
    buttons: isPrintable(disbursement) && (
      <PrintLink
        to="/print/cash-bank/disbursements/$cashDisbursementId"
        params={{ cashDisbursementId: disbursement.id }}
      />
    ),
  };
}
