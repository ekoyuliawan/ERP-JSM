import { getRouteApi } from '@tanstack/react-router';

import { cashMovementList } from '../components/CashMovementList';
import { DocumentListPage } from '../components/DocumentListPage';
import { fetchCashReceipts, useCashReceiptFilterOptions } from '../hooks/useCashReceipts';
import type { CashReceiptSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { cashReceipts } from '../lib/sourceDocuments';

const text = messages.cashReceipts;
const route = getRouteApi('/shell/cash-bank/receipts');

const cashReceiptList = cashMovementList<CashReceiptSummary>({
  document: cashReceipts,
  text,
  idPrefix: 'cash-receipt',
  fetchList: fetchCashReceipts,
  useFilterOptions: useCashReceiptFilterOptions,
  counterparty: { key: 'payer', label: text.payerLabel, of: (receipt) => receipt.payer },
});

export function CashReceiptsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={cashReceiptList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
