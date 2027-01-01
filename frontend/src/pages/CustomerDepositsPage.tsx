import { getRouteApi } from '@tanstack/react-router';

import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import { invoiceListOf } from '../components/invoiceList';
import type { RefFilter } from '../components/ChoiceFilter';
import {
  fetchCustomerDeposits,
  useCustomerDepositFilterOptions,
} from '../hooks/useCustomerDeposits';
import type { SalesInvoiceSummary } from '../lib/api/client';
import type { TextFilter } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import type { SalesInvoiceSearch } from '../lib/salesInvoiceSearch';
import { customerDeposits } from '../lib/sourceDocuments';
import { listNameLeast } from '../theme';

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
  useRefFilters,
  // Its date heading is long, so Faktur Pajak gives way before a Pelanggan's name is cut (#711).
  ...invoiceListOf(text, text.invoiceDateLabel, listNameLeast),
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
