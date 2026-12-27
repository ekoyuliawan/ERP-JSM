import { getRouteApi } from '@tanstack/react-router';
import {
  type DocumentFiltersProps,
  type DocumentListDeclaration,
  DocumentListPage,
} from '../components/DocumentListPage';
import { RefFilterSelect } from '../components/RefFilterSelect';
import { amountColumn, refColumn } from '../components/listColumns';
import { fetchVendorPayments, useVendorPaymentFilterOptions } from '../hooks/useVendorPayments';
import type { VendorPaymentSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { vendorPayments } from '../lib/sourceDocuments';
import { type VendorPaymentSearch, vendorPaymentDateRange } from '../lib/vendorPaymentSearch';

const text = messages.vendorPayments;
const route = getRouteApi('/shell/purchasing/payments');

/** What a Pembayaran Vendor list narrows by besides status and dates: Vendor and rekening. */
function VendorPaymentFilters(props: DocumentFiltersProps<VendorPaymentSearch>) {
  const options = useVendorPaymentFilterOptions();
  return (
    <>
      <RefFilterSelect<VendorPaymentSearch>
        {...props}
        filter={{
          id: 'vendor-payment-vendor-filter',
          label: text.vendorLabel,
          all: text.allVendors,
          field: 'vendor_id',
          choices: options.data?.vendors ?? [],
        }}
      />
      <RefFilterSelect<VendorPaymentSearch>
        {...props}
        filter={{
          id: 'vendor-payment-cash-account-filter',
          label: text.cashAccountLabel,
          all: text.allCashAccounts,
          field: 'cash_account_id',
          choices: options.data?.cash_accounts ?? [],
        }}
      />
    </>
  );
}

const vendorPaymentList: DocumentListDeclaration<VendorPaymentSummary, VendorPaymentSearch> = {
  document: vendorPayments,
  text,
  idPrefix: 'vendor-payment',
  fetchList: fetchVendorPayments,
  columns: [
    {
      title: text.dateLabel,
      key: 'date',
      render: (_, payment) => formatDate(payment.document_date),
    },
    refColumn('vendor', text.vendorLabel, ({ vendor }) => vendor),
    refColumn('cash-account', text.cashAccountLabel, ({ cash_account }) => cash_account),
  ],
  amounts: [amountColumn('total-cash', text.totalCashLabel, (payment) => payment.total_cash)],
  dateRanges: [
    {
      ...vendorPaymentDateRange,
      label: text.dateLabel,
      fromLabel: text.dateFromLabel,
      toLabel: text.dateToLabel,
    },
  ],
  Filters: VendorPaymentFilters,
};

export function VendorPaymentsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={vendorPaymentList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
