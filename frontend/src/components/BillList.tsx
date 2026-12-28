import type { UseQueryResult } from '@tanstack/react-query';

import { type APBillSearch, billDueDateRange, postingDateRange } from '../lib/apBillSearch';
import type { APBillFilterOptions, APBillPage, APBillSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { filterChange } from '../lib/documentSearch';
import type { messages } from '../lib/messages';
import type { SourceDocumentAdapter } from '../lib/sourceDocuments';
import type { DocumentFiltersProps, DocumentListDeclaration } from './DocumentListPage';
import { amountColumn, outstandingColumn, refColumn, textColumn } from './listColumns';
import { RefFilterSelect } from './RefFilterSelect';
import { taxInvoiceColumn, taxInvoiceFilter } from './TaxInvoiceList';

interface BillList {
  document: SourceDocumentAdapter<unknown>;
  text: typeof messages.apBills | typeof messages.vendorDeposits;
  idPrefix: string;
  fetchList: (search: APBillSearch) => Promise<APBillPage>;
  /** The filter's Vendors: every Vendor a document of the list may name. */
  useFilterOptions: () => UseQueryResult<APBillFilterOptions>;
}

/**
 * What the lists of Tagihan Vendor and Uang Muka Vendor declare, the same but for whose documents
 * they hold (ADR 0021).
 */
export function billList({
  document,
  text,
  idPrefix,
  fetchList,
  useFilterOptions,
}: BillList): DocumentListDeclaration<APBillSummary, APBillSearch> {
  function VendorFilter(props: DocumentFiltersProps<APBillSearch>) {
    const filterOptions = useFilterOptions();
    return (
      <RefFilterSelect<APBillSearch>
        {...props}
        filter={{
          id: `${idPrefix}-vendor-filter`,
          label: text.vendorLabel,
          all: text.allVendors,
          field: 'vendor_id',
          choices: filterOptions.data?.vendors ?? [],
        }}
      />
    );
  }
  return {
    document,
    text,
    idPrefix,
    fetchList,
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
    amounts: [amountColumn('total', text.totalLabel, (bill) => bill.total), outstandingColumn],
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
    settles: true,
    LastFilters: taxInvoiceFilter<APBillSearch>(text, (value) =>
      filterChange<APBillSearch>('tax_invoice_recorded', value),
    ),
  };
}
