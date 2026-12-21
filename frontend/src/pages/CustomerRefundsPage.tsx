import { getRouteApi } from '@tanstack/react-router';
import {
  type DocumentFiltersProps,
  type DocumentListDeclaration,
  DocumentListPage,
} from '../components/DocumentListPage';
import { RefFilterSelect } from '../components/RefFilterSelect';
import { fetchCustomerRefunds, useCustomerRefundFilterOptions } from '../hooks/useCustomerRefunds';
import type { CustomerRefundSummary } from '../lib/api/client';
import { type CustomerRefundSearch, customerRefundDateRange } from '../lib/customerRefundSearch';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { customerRefunds } from '../lib/sourceDocuments';

const text = messages.customerRefunds;
const { refLabel } = messages.documentForm;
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
    {
      title: text.customerLabel,
      key: 'customer',
      render: (_, { customer }) => refLabel(customer.code, customer.name),
    },
    {
      title: text.cashAccountLabel,
      key: 'cash-account',
      render: (_, { cash_account }) => refLabel(cash_account.code, cash_account.name),
    },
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
    { ...customerRefundDateRange, fromLabel: text.dateFromLabel, toLabel: text.dateToLabel },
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
