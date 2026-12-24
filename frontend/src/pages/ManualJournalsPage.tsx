import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import { textColumn } from '../components/listColumns';
import { fetchManualJournals } from '../hooks/useManualJournals';
import type { ManualJournalSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { type ManualJournalSearch, manualJournalDateRange } from '../lib/manualJournalSearch';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { manualJournals } from '../lib/sourceDocuments';

const text = messages.manualJournals;
const route = getRouteApi('/shell/finance/manual-journals');

const manualJournalList: DocumentListDeclaration<ManualJournalSummary, ManualJournalSearch> = {
  document: manualJournals,
  text,
  idPrefix: 'manual-journal',
  fetchList: fetchManualJournals,
  columns: [
    {
      title: text.dateLabel,
      key: 'date',
      render: (_, journal) => formatDate(journal.journal_date),
    },
    textColumn('description', text.descriptionLabel, (journal) => journal.description),
  ],
  amounts: [
    {
      title: text.totalDebitLabel,
      key: 'debit',
      align: 'right',
      render: (_, journal) => formatAmount(journal.total_debit, journal.currency.minor_unit),
    },
    {
      title: text.totalCreditLabel,
      key: 'credit',
      align: 'right',
      render: (_, journal) => formatAmount(journal.total_credit, journal.currency.minor_unit),
    },
  ],
  dateRanges: [
    {
      ...manualJournalDateRange,
      label: text.dateLabel,
      fromLabel: text.dateFromLabel,
      toLabel: text.dateToLabel,
    },
  ],
};

export function ManualJournalsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={manualJournalList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
