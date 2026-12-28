import { getRouteApi } from '@tanstack/react-router';

import {
  type DocumentFiltersProps,
  type DocumentListDeclaration,
  DocumentListPage,
} from '../components/DocumentListPage';
import { taxInvoiceColumn, taxInvoiceFilter } from '../components/TaxInvoiceList';
import { amountColumn, outstandingColumn, refColumn } from '../components/listColumns';
import { RefFilterSelect } from '../components/RefFilterSelect';
import { fetchSalesInvoices, useSalesInvoiceFilterOptions } from '../hooks/useSalesInvoices';
import type { SalesInvoiceSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { filterChange } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { type SalesInvoiceSearch, dueDateRange, invoiceDateRange } from '../lib/salesInvoiceSearch';
import { salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoices;
const route = getRouteApi('/shell/sales/invoices');

/** The Pelanggan filter, from every Customer an invoice may name. */
function CustomerFilter(props: DocumentFiltersProps<SalesInvoiceSearch>) {
  const filterOptions = useSalesInvoiceFilterOptions();
  return (
    <RefFilterSelect<SalesInvoiceSearch>
      {...props}
      filter={{
        id: 'sales-invoice-customer-filter',
        label: text.customerLabel,
        all: text.allCustomers,
        field: 'customer_id',
        choices: filterOptions.data?.customers ?? [],
      }}
    />
  );
}

const salesInvoiceList: DocumentListDeclaration<SalesInvoiceSummary, SalesInvoiceSearch> = {
  document: salesInvoices,
  text,
  idPrefix: 'sales-invoice',
  fetchList: fetchSalesInvoices,
  columns: [
    refColumn('customer', text.customerLabel, ({ customer }) => customer),
    {
      title: text.invoiceDateLabel,
      key: 'invoice-date',
      render: (_, invoice) => formatDate(invoice.invoice_date),
    },
    {
      title: text.dueDateLabel,
      key: 'due-date',
      render: (_, invoice) => formatDate(invoice.due_date),
    },
    taxInvoiceColumn(text),
  ],
  amounts: [amountColumn('total', text.totalLabel, (invoice) => invoice.total), outstandingColumn],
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
  Filters: CustomerFilter,
  settles: true,
  LastFilters: taxInvoiceFilter<SalesInvoiceSearch>(text, (value) =>
    filterChange<SalesInvoiceSearch>('tax_invoice_recorded', value),
  ),
};

export function SalesInvoicesPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={salesInvoiceList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
