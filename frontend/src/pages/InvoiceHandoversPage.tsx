import { getRouteApi } from '@tanstack/react-router';
import { Input, Typography } from 'antd';

import {
  ChoiceFilter,
  type RefFilter,
  RefFilterSelect,
  refFilterValue,
} from '../components/ChoiceFilter';
import {
  type ListColumn,
  amountColumn,
  dateColumn,
  refColumn,
} from '../components/documentColumns';
import type { ActiveFilter } from '../components/FilterChips';
import { Forbidden } from '../components/Forbidden';
import { InvoiceHandoverStatusLabel } from '../components/InvoiceHandoverStatusLabel';
import { ListPage } from '../components/ListPage';
import type { ListRange } from '../components/ListRange';
import { RowLink } from '../components/ListTable';
import { RequirePermission } from '../components/RequirePermission';
import { useMe } from '../hooks/useAuth';
import { useDraftOver } from '../hooks/useDraftOver';
import { useInvoiceHandoverFilterOptions, useInvoiceHandovers } from '../hooks/useInvoiceHandovers';
import type { InvoiceHandoverSummary } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import {
  type InvoiceHandoverSearch,
  handoverFilterCount,
  handoverStatuses,
  invoiceHandoverPageSize,
  invoiceHandoverSearchDefaults,
} from '../lib/invoiceHandover';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';
import type { Destination } from '../lib/sourceDocuments';

const text = messages.invoiceHandovers;
const route = getRouteApi('/shell/sales/invoice-handovers');

const detail = ({ id }: { id: string }): Destination => ({
  to: '/sales/invoice-handovers/$invoiceHandoverId',
  params: { invoiceHandoverId: id },
});

const isCancelled = ({ status }: InvoiceHandoverSummary) => status === 'CANCELLED';

const columns: readonly ListColumn<InvoiceHandoverSummary>[] = [
  {
    key: 'number',
    title: text.numberLabel,
    width: 'code',
    always: true,
    render: ({ id, number }) => (
      <RowLink id={id} to={detail({ id })}>
        {number}
      </RowLink>
    ),
  },
  refColumn('customer', text.customerLabel, ({ customer }) => customer, { always: true }),
  dateColumn('handover-date', text.handoverDateLabel, ({ handover_date }) => handover_date),
  {
    key: 'status',
    title: text.statusLabel,
    // "Menunggu diterima" is as long as a Faktur Pajak's number.
    width: 'taxInvoice',
    render: ({ status }) => <InvoiceHandoverStatusLabel status={status} />,
  },
  dateColumn('received-date', text.receivedDateLabel, ({ received_date }) => received_date),
  amountColumn('total', text.totalLabel, ({ total }) => total),
];

const statusOptions = [
  { value: '', label: text.allStatuses },
  ...handoverStatuses.map((status) => ({ value: status, label: text.status[status] })),
];

export function InvoiceHandoversPage() {
  return (
    <RequirePermission permission="invoice_handover.read">
      <InvoiceHandoverList />
    </RequirePermission>
  );
}

function InvoiceHandoverList() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const me = useMe();
  const options = useInvoiceHandoverFilterOptions();
  // Over the number searched for, so a new URL, such as the browser's back button, replaces it.
  const [typed, setTyped] = useDraftOver(search.number);
  const valid =
    search.date_from === '' || search.date_to === '' || search.date_from <= search.date_to;
  const query = useInvoiceHandovers(search, valid);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }
  // A different filter has different pages, so it starts from the first.
  const filter = (change: Partial<InvoiceHandoverSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change, page: 1 }) });
  };
  const range: ListRange = {
    label: text.handoverDateLabel,
    from: {
      id: 'invoice-handover-date-from',
      label: text.handoverDateFromLabel,
      value: search.date_from,
    },
    to: { id: 'invoice-handover-date-to', label: text.handoverDateToLabel, value: search.date_to },
    onChange: ({ from = search.date_from, to = search.date_to }) => {
      filter({ date_from: from, date_to: to });
    },
  };
  const customer: RefFilter<'customer_id'> = {
    id: 'invoice-handover-customer',
    label: text.customerLabel,
    all: text.allCustomers,
    field: 'customer_id',
    choices: options.data?.customers,
  };
  const liftCustomer = () => {
    filter({ customer_id: '' });
  };
  const liftStatus = () => {
    filter({ status: '' });
  };
  const activeFilters: ActiveFilter[] = [
    ...(search.number === ''
      ? []
      : [
          {
            key: 'number',
            label: text.numberLabel,
            value: search.number,
            onRemove: () => {
              filter({ number: '' });
            },
          },
        ]),
    ...(search.customer_id === ''
      ? []
      : [
          {
            key: 'customer',
            label: text.customerLabel,
            value: refFilterValue(customer, search.customer_id),
            onRemove: liftCustomer,
          },
        ]),
    ...(search.status === ''
      ? []
      : [
          {
            key: 'status',
            label: text.statusLabel,
            value: text.status[search.status],
            onRemove: liftStatus,
          },
        ]),
  ];

  return (
    <ListPage<InvoiceHandoverSummary>
      list="invoice-handover"
      text={text}
      loadFailed={text.loadFailed}
      create={
        can(me.data, 'invoice_handover.create') ? { to: '/sales/invoice-handovers/new' } : undefined
      }
      query={query}
      columns={columns}
      detail={detail}
      muted={isCancelled}
      lead={
        <Input.Search
          id="invoice-handover-number"
          aria-label={text.searchNumberLabel}
          // Beside what is typed, so it is still named once filled.
          prefix={<Typography.Text type="secondary">{text.searchNumberLabel}</Typography.Text>}
          value={typed ?? search.number}
          allowClear
          onChange={({ target }) => {
            setTyped(target.value);
          }}
          onSearch={(number) => {
            filter({ number: number.trim() });
          }}
        />
      }
      range={range}
      valid={valid}
      filters={
        <>
          <RefFilterSelect
            filter={customer}
            value={search.customer_id}
            onChange={(id) => {
              filter({ customer_id: id });
            }}
          />
          <ChoiceFilter
            id="invoice-handover-status"
            label={text.statusLabel}
            value={search.status}
            options={statusOptions}
            onChange={(chosen) => {
              filter({ status: handoverStatuses.find((status) => status === chosen) ?? '' });
            }}
          />
        </>
      }
      activeFilters={activeFilters}
      filtered={handoverFilterCount(search) > 0}
      onClear={() => {
        setTyped();
        filter(invoiceHandoverSearchDefaults);
      }}
      page={search.page}
      pageSize={invoiceHandoverPageSize}
      onPage={(page) => {
        void navigate({ search: (prev) => ({ ...prev, page }) });
      }}
    />
  );
}
