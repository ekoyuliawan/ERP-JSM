import { getRouteApi } from '@tanstack/react-router';

import { cashMovementList } from '../components/CashMovementList';
import { DocumentListPage } from '../components/DocumentListPage';
import {
  fetchCashDisbursements,
  useCashDisbursementFilterOptions,
} from '../hooks/useCashDisbursements';
import type { CashDisbursementSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashDisbursements } from '../lib/sourceDocuments';

const text = messages.cashDisbursements;
const route = getRouteApi('/shell/cash-bank/disbursements');

const cashDisbursementList = cashMovementList<CashDisbursementSummary>({
  document: cashDisbursements,
  text,
  idPrefix: 'cash-disbursement',
  fetchList: fetchCashDisbursements,
  useFilterOptions: useCashDisbursementFilterOptions,
  counterparty: {
    key: 'payee',
    label: text.payeeLabel,
    of: (disbursement) => disbursement.payee,
  },
});

export function CashDisbursementsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={cashDisbursementList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
