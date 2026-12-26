import { getRouteApi } from '@tanstack/react-router';
import { Typography } from 'antd';

import {
  type DocumentFiltersProps,
  type DocumentListDeclaration,
  DocumentListPage,
} from '../components/DocumentListPage';
import { FilterToggle } from '../components/FilterToggle';
import { amountColumn, refColumn } from '../components/listColumns';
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

function TaxInvoiceFilter({ search, onSearch }: DocumentFiltersProps<SalesInvoiceSearch>) {
  return (
    <FilterToggle
      label={text.taxInvoiceMissingLabel}
      checked={search.tax_invoice_recorded === 'missing'}
      onChange={(checked) => {
        onSearch(
          filterChange<SalesInvoiceSearch>('tax_invoice_recorded', checked ? 'missing' : ''),
        );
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
    {
      title: text.taxInvoiceColumn,
      key: 'tax-invoice',
      render: (_, invoice) =>
        invoice.awaiting_tax_invoice ? (
          <Typography.Text type="secondary">{text.taxInvoiceAwaiting}</Typography.Text>
        ) : (
          (invoice.tax_invoice_number ?? '')
        ),
    },
  ],
  amounts: [amountColumn('total', text.totalLabel, (invoice) => invoice.total)],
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
  LastFilters: TaxInvoiceFilter,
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
