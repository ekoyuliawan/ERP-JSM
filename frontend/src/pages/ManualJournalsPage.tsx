import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import { amountColumn, textColumn } from '../components/listColumns';
import { fetchManualJournals } from '../hooks/useManualJournals';
import type { ManualJournalSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { type ManualJournalSearch, manualJournalDateRange } from '../lib/manualJournalSearch';
import { messages } from '../lib/messages';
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
    amountColumn('debit', text.totalDebitLabel, (journal) => journal.total_debit),
    amountColumn('credit', text.totalCreditLabel, (journal) => journal.total_credit),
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
