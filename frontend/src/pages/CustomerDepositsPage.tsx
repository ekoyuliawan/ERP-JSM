import { getRouteApi } from '@tanstack/react-router';

import {
  type DocumentFiltersProps,
  type DocumentListDeclaration,
  DocumentListPage,
} from '../components/DocumentListPage';
import { amountColumn, outstandingColumn, refColumn } from '../components/listColumns';
import { RefFilterSelect } from '../components/RefFilterSelect';
import { taxInvoiceColumn, taxInvoiceFilter } from '../components/TaxInvoiceList';
import {
  fetchCustomerDeposits,
  useCustomerDepositFilterOptions,
} from '../hooks/useCustomerDeposits';
import type { SalesInvoiceSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { filterChange } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { type SalesInvoiceSearch, dueDateRange, invoiceDateRange } from '../lib/salesInvoiceSearch';
import { customerDeposits } from '../lib/sourceDocuments';

const text = messages.customerDeposits;
const route = getRouteApi('/shell/sales/deposits');

/** The Pelanggan filter, from every Customer a Uang Muka may name. */
function CustomerFilter(props: DocumentFiltersProps<SalesInvoiceSearch>) {
  const filterOptions = useCustomerDepositFilterOptions();
  return (
    <RefFilterSelect<SalesInvoiceSearch>
      {...props}
      filter={{
        id: 'customer-deposit-customer-filter',
        label: text.customerLabel,
        all: text.allCustomers,
        field: 'customer_id',
        choices: filterOptions.data?.customers ?? [],
      }}
    />
  );
}

/** A Uang Muka Pelanggan is listed and filtered as a Faktur Penjualan is. */
const customerDepositList: DocumentListDeclaration<SalesInvoiceSummary, SalesInvoiceSearch> = {
  document: customerDeposits,
  text,
  idPrefix: 'customer-deposit',
  fetchList: fetchCustomerDeposits,
  columns: [
    refColumn('customer', text.customerLabel, ({ customer }) => customer),
    {
      title: text.invoiceDateLabel,
      key: 'invoice-date',
      render: (_, deposit) => formatDate(deposit.invoice_date),
    },
    {
      title: text.dueDateLabel,
      key: 'due-date',
      render: (_, deposit) => formatDate(deposit.due_date),
    },
    taxInvoiceColumn(text),
  ],
  amounts: [amountColumn('total', text.totalLabel, (deposit) => deposit.total), outstandingColumn],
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

export function CustomerDepositsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={customerDepositList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
