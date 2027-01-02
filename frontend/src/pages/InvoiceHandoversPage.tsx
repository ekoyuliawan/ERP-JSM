import { getRouteApi } from '@tanstack/react-router';
import { useMemo } from 'react';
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
import { useCodeRoom } from '../hooks/useCodeRoom';
import { useMe } from '../hooks/useAuth';
import { useInvoiceHandoverFilterOptions, useInvoiceHandovers } from '../hooks/useInvoiceHandovers';
import type { InvoiceHandoverSummary } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import {
  type InvoiceHandoverSearch,
  handoverFilterCount,
  handoverQueue,
  handoverStatuses,
  invoiceHandoverPageSize,
  invoiceHandoverSearchDefaults,
} from '../lib/invoiceHandover';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import type { Destination } from '../lib/sourceDocuments';

const text = messages.invoiceHandovers;
const listText = messages.documentList;
const route = getRouteApi('/shell/sales/invoice-handovers');

const detail = ({ id }: { id: string }): Destination => ({
  to: '/sales/invoice-handovers/$invoiceHandoverId',
  params: { invoiceHandoverId: id },
});

const isCancelled = ({ status }: InvoiceHandoverSummary) => status === 'CANCELLED';

const columns = (codeRoom: number): readonly ListColumn<InvoiceHandoverSummary>[] => [
  {
    key: 'number',
    title: text.numberLabel,
    width: 'code',
    least: codeRoom,
    always: true,
    sortKey: 'code',
    render: ({ id, number }) => (
      <RowLink id={id} to={detail({ id })} isNumber>
        {number}
      </RowLink>
    ),
  },
  refColumn('customer', text.customerLabel, ({ customer }) => customer, {
    always: true,
    sortKey: 'customer',
    keepsName: true,
  }),
  dateColumn('handover-date', text.handoverDateLabel, ({ handover_date }) => handover_date, {
    sortKey: 'date',
    sortsDownFirst: true,
  }),
  {
    key: 'status',
    title: text.statusLabel,
    width: 'handoverStatus',
    words: ({ status }) => text.status[status],
    weight: 'medium',
    mark: true,
    lends: true,
    render: ({ status }) => <InvoiceHandoverStatusLabel status={status} />,
  },
  dateColumn('received-date', text.receivedDateLabel, ({ received_date }) => received_date),
  amountColumn('total', text.totalLabel, ({ total }) => total, {
    always: true,
    sortKey: 'total',
    sortsDownFirst: true,
  }),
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
  // A search reads every date, so no range stands in its way.
  const word = search.search.trim();
  const valid =
    word !== '' ||
    search.date_from === '' ||
    search.date_to === '' ||
    search.date_from <= search.date_to;
  const query = useInvoiceHandovers(search, valid);
  const codeRoom = useCodeRoom((query.data?.items ?? []).map(({ number }) => number));
  const shownColumns = useMemo(() => columns(codeRoom), [codeRoom]);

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
  const summary = query.data?.summary;
  // Only a list with rows has a foot, whose currency the sum is in.
  const minorUnit = query.data?.items[0]?.currency.minor_unit ?? 0;
  // What may hide what is searched, which the empty list offers to lift.
  const narrowed = search.queue !== '' || search.status !== '' || search.customer_id !== '';
  const activeFilters: ActiveFilter[] = [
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
      columns={shownColumns}
      detail={detail}
      muted={isCancelled}
      queue={{
        value: search.queue === '' ? 'all' : search.queue,
        options: [
          { value: 'all', label: listText.allQueue, count: summary?.queues.all },
          { value: handoverQueue, label: text.status.AWAITING, count: summary?.queues.awaiting },
        ],
        onChange: (chosen) => {
          filter({ queue: chosen === handoverQueue ? handoverQueue : '' });
        },
        failed: query.isError,
        counting: query.isFetching,
      }}
      search={{
        word: search.search,
        ...(narrowed && {
          onWiden: () => {
            filter({ queue: '', status: '', customer_id: '' });
          },
        }),
        datesIgnored: search.date_from !== '' || search.date_to !== '',
        onSearch: (typed) => {
          void navigate({ search: (prev) => ({ ...prev, search: typed, page: 1 }), replace: true });
        },
      }}
      sort={{
        value: search.sort === '' ? '-date' : search.sort,
        onChange: (chosen) => {
          filter({ sort: chosen === '-date' ? '' : chosen });
        },
      }}
      sums={
        summary === undefined || summary.counted.count === 0
          ? undefined
          : {
              counted: text.counted(summary.counted.count),
              amounts: { total: formatAmount(summary.counted.total, minorUnit) },
            }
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
        filter({ ...invoiceHandoverSearchDefaults, sort: search.sort });
      }}
      page={search.page}
      pageSize={invoiceHandoverPageSize}
      onPage={(page) => {
        void navigate({ search: (prev) => ({ ...prev, page }) });
      }}
    />
  );
}
