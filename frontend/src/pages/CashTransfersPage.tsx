import { getRouteApi } from '@tanstack/react-router';

import { cashAccountFilter } from '../components/CashMovementList';
import { DocumentListPage, type DocumentListDeclaration } from '../components/DocumentListPage';
import { fetchCashTransfers, useCashTransferFilterOptions } from '../hooks/useCashTransfers';
import type { CashTransferSummary } from '../lib/api/client';
import { type CashMovementSearch, cashMovementDateRange } from '../lib/cashMovementSearch';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { cashTransfers } from '../lib/sourceDocuments';

const text = messages.cashTransfers;
const { refLabel } = messages.documentForm;
const route = getRouteApi('/shell/cash-bank/transfers');

const cashTransferList: DocumentListDeclaration<CashTransferSummary, CashMovementSearch> = {
  document: cashTransfers,
  text,
  idPrefix: 'cash-transfer',
  fetchList: fetchCashTransfers,
  columns: [
    {
      title: text.dateLabel,
      key: 'date',
      render: (_, transfer) => formatDate(transfer.document_date),
    },
    {
      title: text.sourceLabel,
      key: 'source',
      render: (_, { source_cash_account: source }) => refLabel(source.code, source.name),
    },
    {
      title: text.destinationLabel,
      key: 'destination',
      render: (_, { destination_cash_account: destination }) =>
        refLabel(destination.code, destination.name),
    },
  ],
  amounts: [
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, transfer) => formatAmount(transfer.amount, transfer.currency.minor_unit),
    },
  ],
  dateRanges: [
    { ...cashMovementDateRange, fromLabel: text.dateFromLabel, toLabel: text.dateToLabel },
  ],
  Filters: cashAccountFilter({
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
