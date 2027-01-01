import { getRouteApi } from '@tanstack/react-router';
import { type DocumentListDeclaration, DocumentListPage } from '../components/DocumentListPage';
import type { RefFilter } from '../components/ChoiceFilter';
import { amountColumn, dateColumn, refColumn } from '../components/documentColumns';
import { fetchVendorPayments, useVendorPaymentFilterOptions } from '../hooks/useVendorPayments';
import type { VendorPaymentSummary } from '../lib/api/client';
import type { TextFilter } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { vendorPayments } from '../lib/sourceDocuments';
import { type VendorPaymentSearch, vendorPaymentDateRange } from '../lib/vendorPaymentSearch';
import { listNameLeast } from '../theme';

const text = messages.vendorPayments;
const route = getRouteApi('/shell/purchasing/payments');

/** What a Pembayaran Vendor list narrows by besides status and dates: Vendor and rekening. */
function useRefFilters(): readonly RefFilter<TextFilter<VendorPaymentSearch>>[] {
  const options = useVendorPaymentFilterOptions();
  return [
    {
      id: 'vendor-payment-vendor-filter',
      label: text.vendorLabel,
      all: text.allVendors,
      field: 'vendor_id',
      choices: options.data?.vendors,
    },
    {
      id: 'vendor-payment-cash-account-filter',
      label: text.cashAccountLabel,
      all: text.allCashAccounts,
      field: 'cash_account_id',
      choices: options.data?.cash_accounts,
    },
  ];
}

const vendorPaymentList: DocumentListDeclaration<VendorPaymentSummary, VendorPaymentSearch> = {
  document: vendorPayments,
  text,
  idPrefix: 'vendor-payment',
  longCode: true,
  fetchList: fetchVendorPayments,
  columns: [
    refColumn('vendor', text.vendorLabel, ({ vendor }) => vendor, {
      always: true,
      sortKey: 'vendor',
      least: listNameLeast,
    }),
    dateColumn('date', text.dateLabel, (payment) => payment.document_date, {
      sortKey: 'date',
      sortsDownFirst: true,
    }),
    refColumn('cash-account', text.cashAccountLabel, ({ cash_account }) => cash_account, {
      yields: 1,
    }),
  ],
  amounts: [
    amountColumn('total-cash', text.totalCashLabel, (payment) => payment.total_cash, {
      always: true,
      sortKey: 'total',
      sortsDownFirst: true,
    }),
  ],
  worklist: { posted: text.posted, submittedOnly: true, totalKey: 'total-cash' },
  dateRanges: [
    {
      ...vendorPaymentDateRange,
      label: text.dateLabel,
      fromLabel: text.dateFromLabel,
      toLabel: text.dateToLabel,
    },
  ],
  useRefFilters,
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
