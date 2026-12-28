import { Link, getRouteApi } from '@tanstack/react-router';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { Alert, Table, type TableColumnsType, theme } from 'antd';

import { Amount } from '../components/Amount';
import { ButtonLink } from '../components/ButtonLink';
import { Forbidden } from '../components/Forbidden';
import { InvoiceHandoverFilters } from '../components/InvoiceHandoverFilters';
import { InvoiceHandoverStatusLabel } from '../components/InvoiceHandoverStatusLabel';
import { ListContent } from '../components/ListContent';
import { tableContent } from '../components/LoadOutline';
import { NoData, Page } from '../components/Page';
import {
  codeClass,
  mutedRowClass,
  nameClass,
  pageTableLook,
  wholeClass,
} from '../components/pageTable';
import { RequirePermission } from '../components/RequirePermission';
import { ResultAnnouncement } from '../components/ResultAnnouncement';
import { useMe } from '../hooks/useAuth';
import { useInvoiceHandovers } from '../hooks/useInvoiceHandovers';
import type { InvoiceHandoverSummary } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import {
  type InvoiceHandoverSearch,
  handoverFilterCount,
  invoiceHandoverPageSize,
} from '../lib/invoiceHandover';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';

const text = messages.invoiceHandovers;
const route = getRouteApi('/shell/sales/invoice-handovers');

const columns: TableColumnsType<InvoiceHandoverSummary> = [
  {
    title: text.numberLabel,
    key: 'number',
    render: (_, { id, number }) => (
      <Link
        to="/sales/invoice-handovers/$invoiceHandoverId"
        params={{ invoiceHandoverId: id }}
        className={codeClass}
      >
        {number}
      </Link>
    ),
  },
  {
    title: text.customerLabel,
    key: 'customer',
    render: (_, { customer }) => (
      <div className={nameClass}>
        {messages.documentForm.refLabel(customer.code, customer.name)}
      </div>
    ),
  },
  {
    title: text.handoverDateLabel,
    key: 'handover-date',
    className: wholeClass,
    render: (_, { handover_date }) => formatDate(handover_date),
  },
  {
    title: text.statusLabel,
    key: 'status',
    render: (_, { status }) => <InvoiceHandoverStatusLabel status={status} />,
  },
  {
    title: text.receivedDateLabel,
    key: 'received-date',
    className: wholeClass,
    render: (_, { received_date }) =>
      received_date === undefined ? '' : formatDate(received_date),
  },
  {
    title: text.totalLabel,
    key: 'total',
    align: 'end',
    render: (_, { total, currency }) => <Amount shown={formatAmount(total, currency.minor_unit)} />,
  },
];

export function InvoiceHandoversPage() {
  return (
    <RequirePermission permission="invoice_handover.read">
      <InvoiceHandoverList />
    </RequirePermission>
  );
}

function InvoiceHandoverList() {
  const { token } = theme.useToken();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const me = useMe();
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
  const filtered = handoverFilterCount(search) > 0;
  const emptyText = filtered ? text.emptyFiltered : text.empty;
  return (
    <Page
      title={text.title}
      actions={
        can(me.data, 'invoice_handover.create') && (
          <ButtonLink primary icon={<PlusIcon aria-hidden />} to="/sales/invoice-handovers/new">
            {text.create}
          </ButtonLink>
        )
      }
    >
      <InvoiceHandoverFilters search={search} onSearch={filter} />
      {!valid && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={messages.documentForm.invalidRange}
        />
      )}
      <ListContent message={text.loadFailed} query={query} asked={valid}>
        {(shown) => (
          <Table<InvoiceHandoverSummary>
            {...tableContent(shown, <NoData filtered={filtered}>{emptyText}</NoData>)}
            rowKey="id"
            columns={columns}
            scroll={{ x: 'max-content' }}
            {...pageTableLook}
            rowClassName={({ status }) => (status === 'CANCELLED' ? mutedRowClass : '')}
            pagination={{
              current: search.page,
              pageSize: invoiceHandoverPageSize,
              total: valid ? (query.data?.total ?? 0) : 0,
              showSizeChanger: false,
              showTotal: (total) => text.total(total),
              onChange: (page) => {
                void navigate({ search: (prev) => ({ ...prev, page }) });
              },
            }}
          />
        )}
      </ListContent>
      <ResultAnnouncement query={query} total={text.total} empty={emptyText} />
    </Page>
  );
}
