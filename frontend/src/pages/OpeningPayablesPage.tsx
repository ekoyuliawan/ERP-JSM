import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import { amountColumn } from '../components/listColumns';
import { fetchOpeningPayables } from '../hooks/useOpeningPayables';
import type { OpeningPayableSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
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
    {
      title: text.dateLabel,
      key: 'date',
      render: (_, document) => formatDate(document.document_date),
    },
    {
      title: text.lineCountLabel,
      dataIndex: 'line_count',
      key: 'line-count',
      align: 'right',
    },
  ],
  amounts: [amountColumn('total', text.totalLabel, (document) => document.total)],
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
