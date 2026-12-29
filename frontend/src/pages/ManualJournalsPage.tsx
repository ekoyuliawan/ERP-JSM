import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import { amountColumn, dateColumn, nameColumn } from '../components/documentColumns';
import { fetchManualJournals } from '../hooks/useManualJournals';
import type { ManualJournalSummary } from '../lib/api/client';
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
    dateColumn('date', text.dateLabel, (journal) => journal.journal_date),
    nameColumn('description', text.descriptionLabel, (journal) => journal.description),
  ],
  amounts: [
    amountColumn('debit', text.totalDebitLabel, (journal) => journal.total_debit),
    amountColumn('credit', text.totalCreditLabel, (journal) => journal.total_credit, {}),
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
