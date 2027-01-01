import { getRouteApi } from '@tanstack/react-router';
import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import type { RefFilter } from '../components/ChoiceFilter';
import { amountColumn, dateColumn, refColumn } from '../components/documentColumns';
import { fetchCustomerRefunds, useCustomerRefundFilterOptions } from '../hooks/useCustomerRefunds';
import type { CustomerRefundSummary } from '../lib/api/client';
import { type CustomerRefundSearch, customerRefundDateRange } from '../lib/customerRefundSearch';
import type { TextFilter } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { customerRefunds } from '../lib/sourceDocuments';
import { listNameLeast } from '../theme';

const text = messages.customerRefunds;
const route = getRouteApi('/shell/sales/customer-refunds');

/** What a Pengembalian Dana list narrows by besides status and dates: Pelanggan and rekening. */
function useRefFilters(): readonly RefFilter<TextFilter<CustomerRefundSearch>>[] {
  const options = useCustomerRefundFilterOptions();
  return [
    {
      id: 'customer-refund-customer-filter',
      label: text.customerLabel,
      all: text.allCustomers,
      field: 'customer_id',
      choices: options.data?.customers,
    },
    {
      id: 'customer-refund-cash-account-filter',
      label: text.cashAccountLabel,
      all: text.allCashAccounts,
      field: 'cash_account_id',
      choices: options.data?.cash_accounts,
    },
  ];
}

const customerRefundList: DocumentListDeclaration<CustomerRefundSummary, CustomerRefundSearch> = {
  document: customerRefunds,
  text,
  idPrefix: 'customer-refund',
  longCode: true,
  fetchList: fetchCustomerRefunds,
  columns: [
    refColumn('customer', text.customerLabel, ({ customer }) => customer, {
      always: true,
      sortKey: 'customer',
      least: listNameLeast,
    }),
    dateColumn('date', text.dateColumnLabel, (refund) => refund.document_date, {
      sortKey: 'date',
      sortsDownFirst: true,
    }),
    refColumn('cash-account', text.cashAccountLabel, ({ cash_account }) => cash_account, {
      yields: 1,
    }),
  ],
  amounts: [
    amountColumn('amount', text.amountLabel, (refund) => refund.amount, {
      always: true,
      sortKey: 'total',
      sortsDownFirst: true,
    }),
  ],
  dateRanges: [
    {
      ...customerRefundDateRange,
      label: text.dateLabel,
      fromLabel: text.dateFromLabel,
      toLabel: text.dateToLabel,
    },
  ],
  useRefFilters,
  worklist: { posted: text.posted, submittedOnly: true, totalKey: 'amount' },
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
