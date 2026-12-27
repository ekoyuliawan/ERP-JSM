import { getRouteApi } from '@tanstack/react-router';

import {
  type DocumentFiltersProps,
  type DocumentListDeclaration,
  DocumentListPage,
} from '../components/DocumentListPage';
import { amountColumn, refColumn, textColumn } from '../components/listColumns';
import { RefFilterSelect } from '../components/RefFilterSelect';
import { taxInvoiceColumn, taxInvoiceFilter } from '../components/TaxInvoiceList';
import { fetchAPBills, useAPBillFilterOptions } from '../hooks/useAPBills';
import { type APBillSearch, billDueDateRange, postingDateRange } from '../lib/apBillSearch';
import type { APBillSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { filterChange } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { apBills } from '../lib/sourceDocuments';

const text = messages.apBills;
const route = getRouteApi('/shell/purchasing/bills');

/** The Vendor filter, from every Vendor a bill may name. */
function VendorFilter(props: DocumentFiltersProps<APBillSearch>) {
  const filterOptions = useAPBillFilterOptions();
  return (
    <RefFilterSelect<APBillSearch>
      {...props}
      filter={{
        id: 'ap-bill-vendor-filter',
        label: text.vendorLabel,
        all: text.allVendors,
        field: 'vendor_id',
        choices: filterOptions.data?.vendors ?? [],
      }}
    />
  );
}

const apBillList: DocumentListDeclaration<APBillSummary, APBillSearch> = {
  document: apBills,
  text,
  idPrefix: 'ap-bill',
  fetchList: fetchAPBills,
  columns: [
    refColumn('vendor', text.vendorLabel, ({ vendor }) => vendor),
    textColumn('bill-number', text.billNumberLabel, (bill) => bill.vendor_bill_number),
    {
      title: text.postingDateLabel,
      key: 'posting-date',
      render: (_, bill) => formatDate(bill.posting_date),
    },
    {
      title: text.dueDateLabel,
      key: 'due-date',
      render: (_, bill) => formatDate(bill.due_date),
    },
    taxInvoiceColumn(text),
  ],
  amounts: [amountColumn('total', text.totalLabel, (bill) => bill.total)],
  dateRanges: [
    {
      ...postingDateRange,
      label: text.postingDateLabel,
      fromLabel: text.postingDateFromLabel,
      toLabel: text.postingDateToLabel,
    },
    {
      ...billDueDateRange,
      label: text.dueDateLabel,
      fromLabel: text.dueDateFromLabel,
      toLabel: text.dueDateToLabel,
    },
  ],
  Filters: VendorFilter,
  LastFilters: taxInvoiceFilter<APBillSearch>(text, (value) =>
    filterChange<APBillSearch>('tax_invoice_recorded', value),
  ),
};

export function APBillsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={apBillList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
