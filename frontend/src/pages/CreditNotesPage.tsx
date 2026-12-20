import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import { fetchCreditNotes } from '../hooks/useCreditNotes';
import type { CreditNoteSummary } from '../lib/api/client';
import { type CreditNoteSearch, creditNoteDateRange } from '../lib/creditNoteSearch';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { creditNotes } from '../lib/sourceDocuments';

const text = messages.creditNotes;
const { refLabel } = messages.documentForm;
const route = getRouteApi('/shell/sales/credit-notes');

const creditNoteList: DocumentListDeclaration<CreditNoteSummary, CreditNoteSearch> = {
  document: creditNotes,
  text,
  idPrefix: 'credit-note',
  fetchList: fetchCreditNotes,
  columns: [
    {
      title: text.dateLabel,
      key: 'date',
      render: (_, note) => formatDate(note.document_date),
    },
    {
      title: text.customerLabel,
      key: 'customer',
      render: (_, { customer }) => refLabel(customer.code, customer.name),
    },
    {
      title: text.invoiceLabel,
      key: 'invoice',
      render: (_, { sales_invoice }) => sales_invoice.number,
    },
  ],
  amounts: [
    {
      title: text.totalLabel,
      key: 'total',
      align: 'right',
      render: (_, note) => formatAmount(note.total, note.currency.minor_unit),
    },
  ],
  dateRanges: [
    { ...creditNoteDateRange, fromLabel: text.dateFromLabel, toLabel: text.dateToLabel },
  ],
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
