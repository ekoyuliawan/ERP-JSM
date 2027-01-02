import type { UseQueryResult } from '@tanstack/react-query';

import { type APBillSearch, billDueDateRange, postingDateRange } from '../lib/apBillSearch';
import type { APBillFilterOptions, APBillPage, APBillSummary } from '../lib/api/client';
import type { TextFilter } from '../lib/documentSearch';
import type { messages } from '../lib/messages';
import type { SourceDocumentAdapter } from '../lib/sourceDocuments';
import type { RefFilter } from './ChoiceFilter';
import type { DocumentListDeclaration } from './DocumentListPage';
import {
  amountColumn,
  dateColumn,
  nameColumn,
  outstandingColumn,
  refColumn,
  taxInvoiceColumn,
} from './documentColumns';

interface BillList {
  document: SourceDocumentAdapter<{ version: number }>;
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
  function useVendorFilter(): readonly RefFilter<TextFilter<APBillSearch>>[] {
    const filterOptions = useFilterOptions();
    return [
      {
        id: `${idPrefix}-vendor-filter`,
        label: text.vendorLabel,
        all: text.allVendors,
        field: 'vendor_id',
        choices: filterOptions.data?.vendors,
      },
    ];
  }
  return {
    document,
    text,
    idPrefix,
    fetchList,
    columns: [
      refColumn('vendor', text.vendorLabel, ({ vendor }) => vendor, {
        always: true,
        sortKey: 'vendor',
      }),
      nameColumn('bill-number', text.billNumberLabel, (bill) => bill.vendor_bill_number, {
        width: 'reference',
        yields: 2,
        isNumber: true,
      }),
      dateColumn('posting-date', text.postingDateLabel, (bill) => bill.posting_date, {
        yields: 3,
        sortKey: 'date',
        sortsDownFirst: true,
      }),
      dateColumn('due-date', text.dueDateLabel, (bill) => bill.due_date, { sortKey: 'due_date' }),
    ],
    amounts: [
      taxInvoiceColumn(text),
      amountColumn('total', text.totalLabel, (bill) => bill.total, {
        always: true,
        sortKey: 'total',
        sortsDownFirst: true,
      }),
      outstandingColumn,
    ],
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
    useRefFilters: useVendorFilter,
    settles: true,
    awaitsTaxInvoice: true,
    worklist: { posted: text.posted },
  };
}
