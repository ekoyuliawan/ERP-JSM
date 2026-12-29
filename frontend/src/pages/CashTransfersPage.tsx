import { getRouteApi } from '@tanstack/react-router';

import { useCashAccountFilter } from '../components/CashMovementList';
import { DocumentListPage, type DocumentListDeclaration } from '../components/DocumentListPage';
import { amountColumn, dateColumn, refColumn } from '../components/documentColumns';
import { fetchCashTransfers, useCashTransferFilterOptions } from '../hooks/useCashTransfers';
import type { CashTransferSummary } from '../lib/api/client';
import { type CashMovementSearch, cashMovementDateRange } from '../lib/cashMovementSearch';
import { messages } from '../lib/messages';
import { cashTransfers } from '../lib/sourceDocuments';

const text = messages.cashTransfers;
const route = getRouteApi('/shell/cash-bank/transfers');

const cashTransferList: DocumentListDeclaration<CashTransferSummary, CashMovementSearch> = {
  document: cashTransfers,
  text,
  idPrefix: 'cash-transfer',
  longCode: true,
  fetchList: fetchCashTransfers,
  columns: [
    dateColumn('date', text.dateLabel, (transfer) => transfer.document_date, {
      sortKey: 'date',
      sortsDownFirst: true,
    }),
    refColumn('source', text.sourceLabel, (transfer) => transfer.source_cash_account),
    refColumn(
      'destination',
      text.destinationLabel,
      (transfer) => transfer.destination_cash_account,
    ),
  ],
  amounts: [
    amountColumn('amount', text.amountLabel, (transfer) => transfer.amount, {
      always: true,
      sortKey: 'total',
      sortsDownFirst: true,
    }),
  ],
  dateRanges: [
    {
      ...cashMovementDateRange,
      label: text.dateLabel,
      fromLabel: text.dateFromLabel,
      toLabel: text.dateToLabel,
    },
  ],
  worklist: { posted: text.posted, submittedOnly: true, totalKey: 'amount' },
  useRefFilters: () =>
    useCashAccountFilter({
      text,
      idPrefix: 'cash-transfer',
      useFilterOptions: useCashTransferFilterOptions,
    }),
};

export function CashTransfersPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={cashTransferList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
