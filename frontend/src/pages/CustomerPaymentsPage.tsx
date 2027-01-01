import { getRouteApi } from '@tanstack/react-router';
import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import type { RefFilter } from '../components/ChoiceFilter';
import { amountColumn, dateColumn, refColumn } from '../components/documentColumns';
import {
  fetchCustomerPayments,
  useCustomerPaymentFilterOptions,
} from '../hooks/useCustomerPayments';
import type { CustomerPaymentSummary } from '../lib/api/client';
import { type CustomerPaymentSearch, customerPaymentDateRange } from '../lib/customerPaymentSearch';
import type { TextFilter } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { customerPayments } from '../lib/sourceDocuments';
import { listNameLeast } from '../theme';

const text = messages.customerPayments;
const route = getRouteApi('/shell/sales/customer-payments');

/** What a Penerimaan Pelanggan list narrows by besides status and dates: Pelanggan and rekening. */
function useRefFilters(): readonly RefFilter<TextFilter<CustomerPaymentSearch>>[] {
  const options = useCustomerPaymentFilterOptions();
  return [
    {
      id: 'customer-payment-customer-filter',
      label: text.customerLabel,
      all: text.allCustomers,
      field: 'customer_id',
      choices: options.data?.customers,
    },
    {
      id: 'customer-payment-cash-account-filter',
      label: text.cashAccountLabel,
      all: text.allCashAccounts,
      field: 'cash_account_id',
      choices: options.data?.cash_accounts,
    },
  ];
}

const customerPaymentList: DocumentListDeclaration<CustomerPaymentSummary, CustomerPaymentSearch> =
  {
    document: customerPayments,
    text,
    idPrefix: 'customer-payment',
    longCode: true,
    fetchList: fetchCustomerPayments,
    columns: [
      refColumn('customer', text.customerLabel, ({ customer }) => customer, {
        always: true,
        sortKey: 'customer',
        least: listNameLeast,
      }),
      dateColumn('date', text.dateColumnLabel, (payment) => payment.document_date, {
        sortKey: 'date',
        sortsDownFirst: true,
      }),
      refColumn('cash-account', text.cashAccountLabel, ({ cash_account }) => cash_account, {
        yields: 1,
      }),
    ],
    amounts: [
      amountColumn('cash-received', text.cashReceivedLabel, (payment) => payment.cash_received, {
        always: true,
        sortKey: 'total',
        sortsDownFirst: true,
      }),
      amountColumn('settled', text.settledTotalLabel, (payment) => payment.total_settled),
    ],
    dateRanges: [
      {
        ...customerPaymentDateRange,
        label: text.dateLabel,
        fromLabel: text.dateFromLabel,
        toLabel: text.dateToLabel,
      },
    ],
    useRefFilters,
    worklist: { posted: text.posted, submittedOnly: true, totalKey: 'cash-received' },
  };

export function CustomerPaymentsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={customerPaymentList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
