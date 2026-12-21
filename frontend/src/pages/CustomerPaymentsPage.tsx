import { getRouteApi } from '@tanstack/react-router';
import {
  type DocumentFiltersProps,
  type DocumentListDeclaration,
  DocumentListPage,
} from '../components/DocumentListPage';
import { RefFilterSelect } from '../components/RefFilterSelect';
import {
  fetchCustomerPayments,
  useCustomerPaymentFilterOptions,
} from '../hooks/useCustomerPayments';
import type { CustomerPaymentSummary } from '../lib/api/client';
import { type CustomerPaymentSearch, customerPaymentDateRange } from '../lib/customerPaymentSearch';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { customerPayments } from '../lib/sourceDocuments';

const text = messages.customerPayments;
const { refLabel } = messages.documentForm;
const route = getRouteApi('/shell/sales/customer-payments');

/** What a Penerimaan Pelanggan list narrows by besides status and dates: Pelanggan and rekening. */
function CustomerPaymentFilters(props: DocumentFiltersProps<CustomerPaymentSearch>) {
  const options = useCustomerPaymentFilterOptions();
  return (
    <>
      <RefFilterSelect<CustomerPaymentSearch>
        {...props}
        filter={{
          id: 'customer-payment-customer-filter',
          label: text.customerLabel,
          all: text.allCustomers,
          field: 'customer_id',
          choices: options.data?.customers ?? [],
        }}
      />
      <RefFilterSelect<CustomerPaymentSearch>
        {...props}
        filter={{
          id: 'customer-payment-cash-account-filter',
          label: text.cashAccountLabel,
          all: text.allCashAccounts,
          field: 'cash_account_id',
          choices: options.data?.cash_accounts ?? [],
        }}
      />
    </>
  );
}

const customerPaymentList: DocumentListDeclaration<CustomerPaymentSummary, CustomerPaymentSearch> =
  {
    document: customerPayments,
    text,
    idPrefix: 'customer-payment',
    fetchList: fetchCustomerPayments,
    columns: [
      {
        title: text.dateLabel,
        key: 'date',
        render: (_, payment) => formatDate(payment.document_date),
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
        title: text.cashReceivedLabel,
        key: 'cash-received',
        align: 'right',
        render: (_, payment) => formatAmount(payment.cash_received, payment.currency.minor_unit),
      },
    ],
    dateRanges: [
      { ...customerPaymentDateRange, fromLabel: text.dateFromLabel, toLabel: text.dateToLabel },
    ],
    Filters: CustomerPaymentFilters,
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
