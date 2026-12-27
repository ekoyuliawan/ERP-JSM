import { Typography } from 'antd';

import { type DocumentSearch, filterChange } from '../lib/documentSearch';
import type { DocumentFiltersProps } from './DocumentListPage';
import { FilterToggle } from './FilterToggle';

interface TaxInvoiceRow {
  tax_invoice_number?: string | undefined;
  awaiting_tax_invoice: boolean;
}

interface TaxInvoiceListText {
  taxInvoiceColumn: string;
  taxInvoiceMissing: string;
  taxInvoiceMissingLabel: string;
}

/** The Faktur Pajak column: its number, or that a posted document with PPN still waits for it. */
export function taxInvoiceColumn<Row extends TaxInvoiceRow>(text: TaxInvoiceListText) {
  return {
    title: text.taxInvoiceColumn,
    key: 'tax-invoice',
    render: (_: unknown, row: Row) =>
      row.awaiting_tax_invoice ? (
        <Typography.Text type="secondary">{text.taxInvoiceMissing}</Typography.Text>
      ) : (
        (row.tax_invoice_number ?? '')
      ),
  };
}

/** The filter that keeps the documents still waiting for their Faktur Pajak. */
export function taxInvoiceFilter<Search extends DocumentSearch & { tax_invoice_recorded: string }>(
  text: TaxInvoiceListText,
) {
  return function TaxInvoiceFilter({ search, onSearch }: DocumentFiltersProps<Search>) {
    return (
      <FilterToggle
        label={text.taxInvoiceMissingLabel}
        checked={search.tax_invoice_recorded === 'missing'}
        onChange={(checked) => {
          onSearch(
            filterChange<Search>(
              'tax_invoice_recorded' as Parameters<typeof filterChange<Search>>[0],
              checked ? 'missing' : '',
            ),
          );
        }}
      />
    );
  };
}
