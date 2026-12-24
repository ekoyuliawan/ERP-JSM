import { getRouteApi } from '@tanstack/react-router';
import {
  type DocumentFiltersProps,
  type DocumentListDeclaration,
  DocumentListPage,
} from '../components/DocumentListPage';
import { RefFilterSelect } from '../components/RefFilterSelect';
import { refColumn } from '../components/listColumns';
import { fetchCustomerRefunds, useCustomerRefundFilterOptions } from '../hooks/useCustomerRefunds';
import type { CustomerRefundSummary } from '../lib/api/client';
import { type CustomerRefundSearch, customerRefundDateRange } from '../lib/customerRefundSearch';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { customerRefunds } from '../lib/sourceDocuments';

const text = messages.customerRefunds;
const route = getRouteApi('/shell/sales/customer-refunds');

/** What a Pengembalian Dana list narrows by besides status and dates: Pelanggan and rekening. */
function CustomerRefundFilters(props: DocumentFiltersProps<CustomerRefundSearch>) {
  const options = useCustomerRefundFilterOptions();
  return (
    <>
      <RefFilterSelect<CustomerRefundSearch>
        {...props}
        filter={{
          id: 'customer-refund-customer-filter',
          label: text.customerLabel,
          all: text.allCustomers,
          field: 'customer_id',
          choices: options.data?.customers ?? [],
        }}
      />
      <RefFilterSelect<CustomerRefundSearch>
        {...props}
        filter={{
          id: 'customer-refund-cash-account-filter',
          label: text.cashAccountLabel,
          all: text.allCashAccounts,
          field: 'cash_account_id',
          choices: options.data?.cash_accounts ?? [],
        }}
      />
    </>
  );
}

const customerRefundList: DocumentListDeclaration<CustomerRefundSummary, CustomerRefundSearch> = {
  document: customerRefunds,
  text,
  idPrefix: 'customer-refund',
  fetchList: fetchCustomerRefunds,
  columns: [
    {
      title: text.dateLabel,
      key: 'date',
      render: (_, refund) => formatDate(refund.document_date),
    },
    refColumn('customer', text.customerLabel, ({ customer }) => customer),
    refColumn('cash-account', text.cashAccountLabel, ({ cash_account }) => cash_account),
  ],
  amounts: [
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, refund) => formatAmount(refund.amount, refund.currency.minor_unit),
    },
  ],
  dateRanges: [
    {
      ...customerRefundDateRange,
      label: text.dateLabel,
      fromLabel: text.dateFromLabel,
      toLabel: text.dateToLabel,
    },
  ],
  Filters: CustomerRefundFilters,
};

export function CustomerRefundsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={customerRefundList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
