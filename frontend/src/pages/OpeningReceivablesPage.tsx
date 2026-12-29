import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import { amountColumn, countColumn, dateColumn } from '../components/documentColumns';
import { fetchOpeningReceivables } from '../hooks/useOpeningReceivables';
import type { OpeningReceivableSummary } from '../lib/api/client';
import { messages } from '../lib/messages';
import {
  type OpeningReceivableSearch,
  openingReceivableDateRange,
} from '../lib/openingReceivableSearch';
import { openingReceivables } from '../lib/sourceDocuments';

const text = messages.openingReceivables;
const route = getRouteApi('/shell/sales/opening-receivables');

const openingReceivableList: DocumentListDeclaration<
  OpeningReceivableSummary,
  OpeningReceivableSearch
> = {
  document: openingReceivables,
  text,
  idPrefix: 'opening-receivable',
  fetchList: fetchOpeningReceivables,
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
  worklist: { posted: text.posted },
  dateRanges: [
    {
      ...openingReceivableDateRange,
      label: text.dateLabel,
      fromLabel: text.dateFromLabel,
      toLabel: text.dateToLabel,
    },
  ],
};

export function OpeningReceivablesPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={openingReceivableList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
