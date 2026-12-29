import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import { invoiceListOf } from '../components/invoiceList';
import type { RefFilter } from '../components/ChoiceFilter';
import { fetchSalesInvoices, useSalesInvoiceFilterOptions } from '../hooks/useSalesInvoices';
import type { SalesInvoiceSummary } from '../lib/api/client';
import type { TextFilter } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import type { SalesInvoiceSearch } from '../lib/salesInvoiceSearch';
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
  useRefFilters,
  ...invoiceListOf(text, text.dateColumn),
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
