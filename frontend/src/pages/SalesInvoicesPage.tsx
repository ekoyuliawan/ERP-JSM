import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import {
  amountColumn,
  dateColumn,
  outstandingColumn,
  refColumn,
  taxInvoiceColumn,
} from '../components/documentColumns';
import type { RefFilter } from '../components/ChoiceFilter';
import { fetchSalesInvoices, useSalesInvoiceFilterOptions } from '../hooks/useSalesInvoices';
import type { SalesInvoiceSummary } from '../lib/api/client';
import type { TextFilter } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { type SalesInvoiceSearch, dueDateRange, invoiceDateRange } from '../lib/salesInvoiceSearch';
import { salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoices;
const route = getRouteApi('/shell/sales/invoices');

/** The Pelanggan filter, from every Customer an invoice may name. */
function useRefFilters(): readonly RefFilter<TextFilter<SalesInvoiceSearch>>[] {
  const filterOptions = useSalesInvoiceFilterOptions();
  return [
    {
      id: 'sales-invoice-customer-filter',
      label: text.customerLabel,
      all: text.allCustomers,
      field: 'customer_id',
      choices: filterOptions.data?.customers,
    },
  ];
}

const salesInvoiceList: DocumentListDeclaration<SalesInvoiceSummary, SalesInvoiceSearch> = {
  document: salesInvoices,
  text,
  idPrefix: 'sales-invoice',
  fetchList: fetchSalesInvoices,
  columns: [
    refColumn('customer', text.customerLabel, ({ customer }) => customer, {
      always: true,
      sortKey: 'customer',
    }),
    dateColumn('invoice-date', text.invoiceDateLabel, (invoice) => invoice.invoice_date, {
      yields: 2,
      sortKey: 'date',
      sortsDownFirst: true,
    }),
    dateColumn('due-date', text.dueDateLabel, (invoice) => invoice.due_date, {
      sortKey: 'due_date',
    }),
  ],
  amounts: [
    taxInvoiceColumn(text),
    amountColumn('total', text.totalLabel, (invoice) => invoice.total, {
      always: true,
      sortKey: 'total',
      sortsDownFirst: true,
    }),
    outstandingColumn,
  ],
  dateRanges: [
    {
      ...invoiceDateRange,
      label: text.invoiceDateLabel,
      fromLabel: text.invoiceDateFromLabel,
      toLabel: text.invoiceDateToLabel,
    },
    {
      ...dueDateRange,
      label: text.dueDateLabel,
      fromLabel: text.dueDateFromLabel,
      toLabel: text.dueDateToLabel,
    },
  ],
  useRefFilters,
  settles: true,
  awaitsTaxInvoice: true,
  worklist: { posted: text.posted },
};

export function SalesInvoicesPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={salesInvoiceList}
      search={search}
      onSearch={(change, replace = false) =>
        void navigate({ search: (prev) => ({ ...prev, ...change }), replace })
      }
    />
  );
}
