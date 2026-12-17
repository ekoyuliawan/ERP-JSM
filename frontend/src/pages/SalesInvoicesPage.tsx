import { Link, getRouteApi } from '@tanstack/react-router';
import {
  Alert,
  Card,
  Flex,
  Form,
  Input,
  Select,
  Spin,
  Table,
  theme,
  type TableColumnsType,
} from 'antd';

import { ButtonLink } from '../components/ButtonLink';
import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { DocumentStatusTag } from '../components/DocumentStatusTag';
import { useMe } from '../hooks/useAuth';
import { useSalesInvoiceFilterOptions, useSalesInvoices } from '../hooks/useSalesInvoices';
import type { SalesInvoiceSummary } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import {
  type SalesInvoiceDateFilter,
  type SalesInvoiceSearch,
  isFiltered,
  rangesValid,
  salesInvoicePageSize,
  salesInvoiceSearchSchema,
  salesInvoiceStatuses,
} from '../lib/salesInvoiceSearch';
import { cycleText, salesInvoices } from '../lib/sourceDocuments';

const text = messages.salesInvoices;
const cycle = cycleText(salesInvoices);
const route = getRouteApi('/shell/sales/invoices');

export function SalesInvoicesPage() {
  return (
    <RequirePermission permission="sales_invoice.read">
      <SalesInvoicesContent />
    </RequirePermission>
  );
}

const statusOptions: { value: SalesInvoiceSearch['status']; label: string }[] = [
  { value: 'all', label: text.allStatuses },
  ...salesInvoiceStatuses.map((status) => ({
    value: status,
    label: messages.documentStatus[status],
  })),
];

const dateFilters: { name: SalesInvoiceDateFilter; label: string }[] = [
  { name: 'invoice_date_from', label: text.invoiceDateFromLabel },
  { name: 'invoice_date_to', label: text.invoiceDateToLabel },
  { name: 'due_date_from', label: text.dueDateFromLabel },
  { name: 'due_date_to', label: text.dueDateToLabel },
];

const columns: TableColumnsType<SalesInvoiceSummary> = [
  {
    title: cycle.codeLabel,
    key: 'code',
    render: (_, invoice) => (
      <Link to="/sales/invoices/$salesInvoiceId" params={{ salesInvoiceId: invoice.id }}>
        {invoice.number ?? invoice.draft_code}
      </Link>
    ),
  },
  {
    title: text.customerLabel,
    key: 'customer',
    render: (_, { customer }) => text.refLabel(customer.code, customer.name),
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
  {
    title: cycle.statusLabel,
    key: 'status',
    render: (_, invoice) => <DocumentStatusTag status={invoice.status} />,
  },
  {
    title: text.totalLabel,
    key: 'total',
    align: 'right',
    render: (_, invoice) => formatAmount(invoice.total, invoice.currency.minor_unit),
  },
];

function SalesInvoicesContent() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const valid = rangesValid(search);
  const query = useSalesInvoices(search, valid);
  const filterOptions = useSalesInvoiceFilterOptions();

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }

  // A different filter has different pages, so it starts from the first.
  const setFilter = (change: Partial<SalesInvoiceSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change, page: 1 }) });
  };
  const customerOptions = [
    { value: '', label: text.allCustomers },
    ...(filterOptions.data?.customers ?? []).map(({ id, code, name }) => ({
      value: id,
      label: text.refLabel(code, name),
    })),
  ];

  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>}
      extra={
        can(me.data, 'sales_invoice.create') && (
          <ButtonLink type="primary" to="/sales/invoices/new">
            {text.create}
          </ButtonLink>
        )
      }
    >
      <Form layout="inline" style={{ marginBottom: token.marginMD, rowGap: token.marginSM }}>
        <Form.Item label={text.customerLabel} htmlFor="sales-invoice-customer-filter">
          <Select
            id="sales-invoice-customer-filter"
            aria-label={text.customerLabel}
            style={{ minWidth: 240 }}
            showSearch={{ optionFilterProp: 'label' }}
            value={search.customer_id}
            options={customerOptions}
            onChange={(value: string) => {
              setFilter({ customer_id: salesInvoiceSearchSchema.shape.customer_id.parse(value) });
            }}
          />
        </Form.Item>
        <Form.Item label={cycle.statusLabel} htmlFor="sales-invoice-status-filter">
          <Select
            id="sales-invoice-status-filter"
            aria-label={cycle.statusLabel}
            style={{ minWidth: 160 }}
            value={search.status}
            options={statusOptions}
            onChange={(value: string) => {
              setFilter({ status: salesInvoiceSearchSchema.shape.status.parse(value) });
            }}
          />
        </Form.Item>
        {dateFilters.map(({ name, label }) => {
          const id = `sales-invoice-${name.replaceAll('_', '-')}`;
          return (
            <Form.Item key={name} label={label} htmlFor={id}>
              <Input
                id={id}
                type="date"
                value={search[name]}
                onChange={(event) => {
                  setFilter({ [name]: event.target.value });
                }}
              />
            </Form.Item>
          );
        })}
      </Form>
      {!valid && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.invalidRange}
        />
      )}
      {query.isError && !(query.error instanceof PermissionDeniedError) && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={cycle.loadFailed}
        />
      )}
      <Table<SalesInvoiceSummary>
        rowKey="id"
        columns={columns}
        dataSource={valid ? query.data?.items : []}
        loading={query.isFetching}
        locale={{ emptyText: isFiltered(search) ? text.emptyFiltered : text.empty }}
        pagination={{
          current: search.page,
          pageSize: salesInvoicePageSize,
          total: valid ? (query.data?.total ?? 0) : 0,
          showSizeChanger: false,
          showTotal: (total) => text.total(total),
          onChange: (page) => {
            void navigate({ search: (prev) => ({ ...prev, page }) });
          },
        }}
      />
    </Card>
  );
}
