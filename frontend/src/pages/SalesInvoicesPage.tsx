import { getRouteApi } from '@tanstack/react-router';
import { Form, Select } from 'antd';

import {
  type DocumentFiltersProps,
  type DocumentListDeclaration,
  DocumentListPage,
} from '../components/DocumentListPage';
import { fetchSalesInvoices, useSalesInvoiceFilterOptions } from '../hooks/useSalesInvoices';
import type { SalesInvoiceSummary } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { filterChange } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { type SalesInvoiceSearch, dueDateRange, invoiceDateRange } from '../lib/salesInvoiceSearch';
import { salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoices;
const { refLabel } = messages.documentForm;
const route = getRouteApi('/shell/sales/invoices');

/** The Pelanggan filter, from every Customer an invoice may name. */
function CustomerFilter({ search, onSearch }: DocumentFiltersProps<SalesInvoiceSearch>) {
  const filterOptions = useSalesInvoiceFilterOptions();
  const options = [
    { value: '', label: text.allCustomers },
    ...(filterOptions.data?.customers ?? []).map(({ id, code, name }) => ({
      value: id,
      label: refLabel(code, name),
    })),
  ];
  return (
    <Form.Item label={text.customerLabel} htmlFor="sales-invoice-customer-filter">
      <Select
        id="sales-invoice-customer-filter"
        aria-label={text.customerLabel}
        style={{ minWidth: 240 }}
        showSearch={{ optionFilterProp: 'label' }}
        value={search.customer_id}
        options={options}
        onChange={(customerId: string) => {
          onSearch(filterChange<SalesInvoiceSearch>('customer_id', customerId));
        }}
      />
    </Form.Item>
  );
}

const salesInvoiceList: DocumentListDeclaration<SalesInvoiceSummary, SalesInvoiceSearch> = {
  document: salesInvoices,
  text,
  idPrefix: 'sales-invoice',
  fetchList: fetchSalesInvoices,
  columns: [
    {
      title: text.customerLabel,
      key: 'customer',
      render: (_, { customer }) => refLabel(customer.code, customer.name),
    },
    {
      title: text.invoiceDateLabel,
      key: 'invoice-date',
      render: (_, invoice) => formatDate(invoice.invoice_date),
    },
    {
      title: text.dueDateLabel,
      key: 'due-date',
      render: (_, invoice) => formatDate(invoice.due_date),
    },
  ],
  amounts: [
    {
      title: text.totalLabel,
      key: 'total',
      align: 'right',
      render: (_, invoice) => formatAmount(invoice.total, invoice.currency.minor_unit),
    },
  ],
  dateRanges: [
    {
      ...invoiceDateRange,
      fromLabel: text.invoiceDateFromLabel,
      toLabel: text.invoiceDateToLabel,
    },
    { ...dueDateRange, fromLabel: text.dueDateFromLabel, toLabel: text.dueDateToLabel },
  ],
  Filters: CustomerFilter,
};

export function SalesInvoicesPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={salesInvoiceList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
