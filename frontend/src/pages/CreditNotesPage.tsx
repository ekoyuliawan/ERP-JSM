import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import type { RefFilter } from '../components/ChoiceFilter';
import { amountColumn, dateColumn, nameColumn, refColumn } from '../components/documentColumns';
import { fetchCreditNotes, useCreditNoteFilterOptions } from '../hooks/useCreditNotes';
import type { CreditNoteSummary } from '../lib/api/client';
import { type CreditNoteSearch, creditNoteDateRange } from '../lib/creditNoteSearch';
import type { TextFilter } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { creditNotes } from '../lib/sourceDocuments';
import { listNameLeast } from '../theme';

const text = messages.creditNotes;
const route = getRouteApi('/shell/sales/credit-notes');

/** What a Nota Kredit list narrows by besides status and dates: Pelanggan. */
function useRefFilters(): readonly RefFilter<TextFilter<CreditNoteSearch>>[] {
  const options = useCreditNoteFilterOptions();
  return [
    {
      id: 'credit-note-customer-filter',
      label: text.customerLabel,
      all: text.allCustomers,
      field: 'customer_id',
      choices: options.data?.customers,
    },
  ];
}

const creditNoteList: DocumentListDeclaration<CreditNoteSummary, CreditNoteSearch> = {
  document: creditNotes,
  text,
  idPrefix: 'credit-note',
  fetchList: fetchCreditNotes,
  columns: [
    refColumn('customer', text.customerLabel, ({ customer }) => customer, {
      always: true,
      sortKey: 'customer',
      least: listNameLeast,
    }),
    dateColumn('date', text.dateLabel, (note) => note.document_date, {
      sortKey: 'date',
      sortsDownFirst: true,
    }),
    nameColumn('invoice', text.invoiceLabel, ({ sales_invoice }) => sales_invoice.number, {
      // A Faktur's number is as long as a Kode, and is not to be cut.
      width: 'code',
      isNumber: true,
    }),
  ],
  amounts: [
    amountColumn('total', text.totalLabel, (note) => note.total, {
      always: true,
      sortKey: 'total',
      sortsDownFirst: true,
    }),
  ],
  dateRanges: [
    {
      ...creditNoteDateRange,
      label: text.dateLabel,
      fromLabel: text.dateFromLabel,
      toLabel: text.dateToLabel,
    },
  ],
  useRefFilters,
  worklist: { posted: text.posted, submittedOnly: true },
};

export function CreditNotesPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={creditNoteList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
