import type { SalesInvoiceSummary } from '../lib/api/client';
import { type SalesInvoiceSearch, dueDateRange, invoiceDateRange } from '../lib/salesInvoiceSearch';
import type { DocumentListDeclaration } from './DocumentListPage';
import {
  amountColumn,
  dateColumn,
  outstandingColumn,
  refColumn,
  taxInvoiceColumn,
} from './documentColumns';

/** The words the two lists of invoices, Faktur Penjualan and Uang Muka Pelanggan, each say. */
interface InvoiceWords {
  customerLabel: string;
  dueDateLabel: string;
  totalLabel: string;
  invoiceDateLabel: string;
  invoiceDateFromLabel: string;
  invoiceDateToLabel: string;
  dueDateFromLabel: string;
  dueDateToLabel: string;
  taxInvoiceColumn: string;
  taxInvoiceMissing: string;
  posted: (count: number) => string;
}

/**
 * What a Uang Muka Pelanggan is listed, sorted, and filtered by, as a Faktur Penjualan is: all of a
 * list but its document, its words, its read, and its other filters. `dateHeading` heads the column
 * of the invoice date.
 */
export function invoiceListOf(
  text: InvoiceWords,
  dateHeading: string,
  /** What the Pelanggan's column keeps at the least, before another column is left out for it. */
  nameLeast = 0,
): Pick<
  DocumentListDeclaration<SalesInvoiceSummary, SalesInvoiceSearch>,
  'columns' | 'amounts' | 'dateRanges' | 'settles' | 'awaitsTaxInvoice' | 'worklist'
> {
  return {
    columns: [
      refColumn('customer', text.customerLabel, ({ customer }) => customer, {
        always: true,
        sortKey: 'customer',
        least: nameLeast,
      }),
      dateColumn('invoice-date', dateHeading, (invoice) => invoice.invoice_date, {
        yields: 2,
        sortKey: 'date',
        sortsDownFirst: true,
      }),
      dateColumn('due-date', text.dueDateLabel, (invoice) => invoice.due_date, {
        sortKey: 'due_date',
        // Beside a kept name and the invoice date sorted by, nothing else is left to give way at
        // 1200px.
        ...(nameLeast > 0 && { yields: 3 }),
      }),
    ],
    amounts: [
      taxInvoiceColumn(text),
      amountColumn('total', text.totalLabel, (invoice) => invoice.total, {
        always: true,
        sortKey: 'total',
        sortsDownFirst: true,
      }),
      outstandingColumn,
    ],
    dateRanges: [
      {
        ...invoiceDateRange,
        label: text.invoiceDateLabel,
        fromLabel: text.invoiceDateFromLabel,
        toLabel: text.invoiceDateToLabel,
      },
      {
        ...dueDateRange,
        label: text.dueDateLabel,
        fromLabel: text.dueDateFromLabel,
        toLabel: text.dueDateToLabel,
      },
    ],
    settles: true,
    awaitsTaxInvoice: true,
    worklist: { posted: text.posted },
  };
}
