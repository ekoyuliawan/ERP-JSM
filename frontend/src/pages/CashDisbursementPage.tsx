import { getRouteApi } from '@tanstack/react-router';

import { cashMovementBody, cashMovementFields } from '../components/CashMovementDetail';
import { PrintLink } from '../components/PrintLink';
import { SourceDocumentPage } from '../components/SourceDocumentPage';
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
      fields={cashMovementFields<CashDisbursement>(text, {
        label: text.payeeLabel,
        of: (disbursement) => disbursement.payee,
      })}
      body={cashMovementBody(text)}
      links={(disbursement) =>
        isPrintable(disbursement) && (
          <PrintLink
            to="/print/cash-bank/disbursements/$cashDisbursementId"
            params={{ cashDisbursementId: disbursement.id }}
          />
        )
      }
    />
  );
}
