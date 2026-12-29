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
import {
  fetchCustomerDeposits,
  useCustomerDepositFilterOptions,
} from '../hooks/useCustomerDeposits';
import type { SalesInvoiceSummary } from '../lib/api/client';
import type { TextFilter } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { type SalesInvoiceSearch, dueDateRange, invoiceDateRange } from '../lib/salesInvoiceSearch';
import { customerDeposits } from '../lib/sourceDocuments';

const text = messages.customerDeposits;
const route = getRouteApi('/shell/sales/deposits');

/** The Pelanggan filter, from every Customer a Uang Muka may name. */
function useRefFilters(): readonly RefFilter<TextFilter<SalesInvoiceSearch>>[] {
  const filterOptions = useCustomerDepositFilterOptions();
  return [
    {
      id: 'customer-deposit-customer-filter',
      label: text.customerLabel,
      all: text.allCustomers,
      field: 'customer_id',
      choices: filterOptions.data?.customers,
    },
  ];
}

/** A Uang Muka Pelanggan is listed and filtered as a Faktur Penjualan is. */
const customerDepositList: DocumentListDeclaration<SalesInvoiceSummary, SalesInvoiceSearch> = {
  document: customerDeposits,
  text,
  idPrefix: 'customer-deposit',
  fetchList: fetchCustomerDeposits,
  columns: [
    refColumn('customer', text.customerLabel, ({ customer }) => customer, {
      always: true,
      sortKey: 'customer',
    }),
    dateColumn('invoice-date', text.invoiceDateLabel, (deposit) => deposit.invoice_date, {
      yields: 2,
      sortKey: 'date',
      sortsDownFirst: true,
    }),
    dateColumn('due-date', text.dueDateLabel, (deposit) => deposit.due_date, {
      sortKey: 'due_date',
    }),
  ],
  amounts: [
    taxInvoiceColumn(text),
    amountColumn('total', text.totalLabel, (deposit) => deposit.total, {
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

export function CustomerDepositsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={customerDepositList}
      search={search}
      onSearch={(change, replace = false) =>
        void navigate({ search: (prev) => ({ ...prev, ...change }), replace })
      }
    />
  );
}
