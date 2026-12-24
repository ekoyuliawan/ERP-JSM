import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import { fetchOpeningReceivables } from '../hooks/useOpeningReceivables';
import type { OpeningReceivableSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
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
  amounts: [
    {
      title: text.totalLabel,
      key: 'total',
      align: 'right',
      render: (_, document) => formatAmount(document.total, document.currency.minor_unit),
    },
  ],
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
