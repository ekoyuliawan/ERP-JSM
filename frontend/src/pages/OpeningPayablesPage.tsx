import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import { amountColumn, countColumn, dateColumn } from '../components/documentColumns';
import { fetchOpeningPayables } from '../hooks/useOpeningPayables';
import type { OpeningPayableSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import { type OpeningPayableSearch, openingPayableDateRange } from '../lib/openingPayableSearch';
import { openingPayables } from '../lib/sourceDocuments';

const text = messages.openingPayables;
const route = getRouteApi('/shell/purchasing/opening-payables');

const openingPayableList: DocumentListDeclaration<OpeningPayableSummary, OpeningPayableSearch> = {
  document: openingPayables,
  text,
  idPrefix: 'opening-payable',
  fetchList: fetchOpeningPayables,
  columns: [
    dateColumn('date', text.dateLabel, (document) => document.document_date, {
      sortKey: 'date',
      sortsDownFirst: true,
    }),
    countColumn('line-count', text.lineCountLabel, (document) => document.line_count),
  ],
  amounts: [
    amountColumn('total', text.totalLabel, (document) => document.total, {
      always: true,
      sortKey: 'total',
      sortsDownFirst: true,
    }),
  ],
  worklist: { posted: text.posted, submittedOnly: true },
  dateRanges: [
    {
      ...openingPayableDateRange,
      label: text.dateLabel,
      fromLabel: text.dateFromLabel,
      toLabel: text.dateToLabel,
    },
  ],
};

export function OpeningPayablesPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={openingPayableList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
