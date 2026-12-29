import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { ClockIcon } from '@phosphor-icons/react/dist/csr/Clock';
import { getRouteApi } from '@tanstack/react-router';
import { Alert, Button, Form, Table, Typography, theme, type TableColumnsType } from 'antd';
import { useState } from 'react';

import { CancelOutcome } from '../components/CancelOutcome';
import { ConfirmButton } from '../components/ConfirmButton';
import { DateFilter } from '../components/DateFilter';
import { FilterRow } from '../components/FilterRow';
import { Forbidden } from '../components/Forbidden';
import { ListContent } from '../components/ListContent';
import { tableContent } from '../components/LoadOutline';
import { NoData, Page } from '../components/Page';
import { nameClass, pageTableLook, wholeClass } from '../components/pageTable';
import { ReceiveWithholdingCertificatesDialog } from '../components/ReceiveWithholdingCertificatesDialog';
import { RequirePermission } from '../components/RequirePermission';
import { ResultAnnouncement } from '../components/ResultAnnouncement';
import { StatusLabel } from '../components/StatusLabel';
import { UnreceivedWithholdingCertificatesReport } from '../components/UnreceivedWithholdingCertificatesReport';
import { useMe } from '../hooks/useAuth';
import {
  useCancelWithholdingReceipt,
  useWithholdingCertificateFilterOptions,
  useWithholdingCertificates,
} from '../hooks/useWithholdingCertificates';
import { useActionFocus } from '../hooks/useActionFocus';
import { useScrollRegion } from '../hooks/useScrollRegion';
import type { WithholdingCertificate } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { emptiesLastPage } from '../lib/pagination';
import { can } from '../lib/permissions';
import {
  type WithholdingCertificateSearch,
  isWithholdingFiltered,
  isWithholdingRangeValid,
  reportAsOf,
  withholdingCertificatePageSize,
  withholdingCertificateStatusFilters,
} from '../lib/withholdingCertificateSearch';
import { SelectInput } from '../components/SelectInput';

const text = messages.withholdingCertificates;
const { refLabel } = messages.documentForm;
const route = getRouteApi('/shell/sales/withholding-certificates');

const statusOptions = withholdingCertificateStatusFilters.map((status) => ({
  value: status,
  label: status === 'all' ? text.allStatuses : text.statuses[status],
}));

const statusLooks = {
  PENDING: { Icon: ClockIcon, tone: 'attention' },
  RECEIVED: { Icon: CheckCircleIcon, tone: 'posted' },
  CORRECTION_PENDING: { Icon: ArrowCounterClockwiseIcon, tone: 'info' },
} as const satisfies Record<WithholdingCertificate['status'], object>;

function columns(minorUnit: number): TableColumnsType<WithholdingCertificate> {
  return [
    {
      title: text.withheldDateLabel,
      key: 'withheld-date',
      render: (_, { withheld_date }) => (
        <span className={wholeClass}>{formatDate(withheld_date)}</span>
      ),
    },
    {
      title: text.customerLabel,
      key: 'customer',
      render: (_, { customer }) => (
        <div className={nameClass}>{refLabel(customer.code, customer.name)}</div>
      ),
    },
    {
      title: text.paymentLabel,
      key: 'payment',
      render: (_, { customer_payment }) => customer_payment.number,
    },
    { title: text.invoiceLabel, key: 'invoice', render: (_, { invoice }) => invoice.number },
    {
      title: text.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, { amount }) => formatAmount(amount, minorUnit),
    },
    {
      title: text.statusLabel,
      key: 'status',
      render: (_, { status }) => (
        <StatusLabel {...statusLooks[status]} status={status}>
          {text.statuses[status]}
        </StatusLabel>
      ),
    },
    {
      title: text.numberLabel,
      key: 'number',
      render: (_, { number, previous_numbers }) => (
        <>
          <span className={wholeClass}>{number ?? ''}</span>
          {previous_numbers.map((previous) => (
            <div key={`${previous.number}-${previous.received_date}`}>
              <Typography.Text type="secondary">
                {text.previousNumber(previous.number, formatDate(previous.received_date))}
              </Typography.Text>
            </div>
          ))}
        </>
      ),
    },
    {
      title: text.receivedDateLabel,
      key: 'received-date',
      render: (_, { received_date }) => (
        <span className={wholeClass}>
          {received_date === null ? '' : formatDate(received_date)}
        </span>
      ),
    },
  ];
}

export function WithholdingCertificatesPage() {
  return (
    <RequirePermission permission="withholding_certificate.read">
      <WithholdingCertificates />
    </RequirePermission>
  );
}

function WithholdingCertificates() {
  const { token } = theme.useToken();
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const [selected, setSelected] = useState<string[]>([]);
  // The dialog keeps what was chosen when it opened: a reload after a refusal does not shrink it.
  const [receiving, setReceiving] = useState<{ correction: boolean; ids: string[] } | null>(null);
  const rangeValid = isWithholdingRangeValid(search);
  const query = useWithholdingCertificates(search, rangeValid);
  const options = useWithholdingCertificateFilterOptions();
  const cancel = useCancelWithholdingReceipt();
  const { sentFrom, mayFocus } = useActionFocus();
  const scrollRegion = useScrollRegion(text.title);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  // What the last cancelled receipt said, cleared once the User moves on.
  const forgetCancelled = () => {
    if (cancel.isSuccess) {
      cancel.reset();
    }
  };
  // A different filter or page shows different rows, so what was ticked is let go of.
  const onSearch = (change: Partial<WithholdingCertificateSearch>) => {
    setSelected([]);
    forgetCancelled();
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const onFilter = (change: Partial<WithholdingCertificateSearch>) => {
    onSearch({ ...change, page: 1 });
  };
  // Rows received or cancelled leave a filter by status; a last page they empty is stepped back from.
  const stepBack = (changed: number) => {
    const shown = {
      page: search.page,
      pageSize: withholdingCertificatePageSize,
      total: query.data?.total ?? 0,
    };
    if (search.status !== 'all' && emptiesLastPage(shown, changed)) {
      // Saved, though the dialog that recorded it has not closed yet: nothing to ask about.
      void navigate({
        search: (prev) => ({ ...prev, page: search.page - 1 }),
        replace: true,
        ignoreBlocker: true,
      });
    }
  };
  const canUpdate = me.data !== undefined && can(me.data, 'withholding_certificate.update');
  // Only the rows of this page are known, and only they can be ticked: one that left the page on a
  // reload is not acted on unseen.
  const chosen = (query.data?.items ?? []).filter(({ id }) => selected.includes(id));
  const chosenIds = chosen.map(({ id }) => id);
  const none = chosen.length === 0;
  // What the server takes: a first Bukti Potong for those not yet received, a corrected one for those
  // waiting for it, and the cancellation of a receipt for those received.
  const allReceived = chosen.every(({ status }) => status === 'RECEIVED');
  const noneReceived = chosen.every(({ status }) => status !== 'RECEIVED');
  const anyWaiting = chosen.some(({ status }) => status === 'CORRECTION_PENDING');
  const allWaiting = chosen.every(({ status }) => status === 'CORRECTION_PENDING');
  const filtered = isWithholdingFiltered(search);
  const emptyText = filtered ? text.emptyFiltered : text.empty;
  const idPrefix = 'withholding-certificate';

  const actions = (
    <>
      {!none && <span>{text.selectedCount(chosen.length)}</span>}
      {!allReceived && !noneReceived && <span>{text.mixedState}</span>}
      <ConfirmButton
        title={text.cancelReceipt}
        description={text.cancelConfirm(chosen.length)}
        confirmLabel={text.cancelReceipt}
        cancelLabel={text.cancel}
        onConfirm={async (button) => {
          sentFrom(button);
          forgetCancelled();
          await cancel.mutateAsync(chosenIds);
          setSelected([]);
          stepBack(chosenIds.length);
        }}
        disabled={none || !allReceived}
      >
        {text.cancelReceipt}
      </ConfirmButton>
      <Button
        disabled={none || !allWaiting}
        onClick={() => {
          forgetCancelled();
          setReceiving({ correction: true, ids: chosenIds });
        }}
      >
        {text.receiveCorrection}
      </Button>
      <Button
        type="primary"
        disabled={none || anyWaiting}
        onClick={() => {
          forgetCancelled();
          setReceiving({ correction: false, ids: chosenIds });
        }}
      >
        {text.receive}
      </Button>
    </>
  );

  return (
    <>
      <Page title={text.title} {...(canUpdate && { actions })}>
        <FilterRow>
          <Form.Item label={text.customerLabel} htmlFor={`${idPrefix}-customer-filter`}>
            <SelectInput
              id={`${idPrefix}-customer-filter`}
              aria-label={text.customerLabel}
              style={{ minWidth: 240 }}
              showSearch={{ optionFilterProp: 'label' }}
              value={search.customer_id}
              options={[
                { value: '', label: text.allCustomers },
                ...(options.data?.customers ?? []).map(({ id, code, name }) => ({
                  value: id,
                  label: refLabel(code, name),
                })),
              ]}
              onChange={(customerId: string) => {
                onFilter({ customer_id: customerId });
              }}
            />
          </Form.Item>
          <Form.Item label={text.statusLabel} htmlFor={`${idPrefix}-status-filter`}>
            <SelectInput
              id={`${idPrefix}-status-filter`}
              aria-label={text.statusLabel}
              style={{ minWidth: 200 }}
              value={search.status}
              options={statusOptions}
              onChange={(status: WithholdingCertificateSearch['status']) => {
                onFilter({ status });
              }}
            />
          </Form.Item>
          {(
            [
              ['date_from', text.dateFromLabel],
              ['date_to', text.dateToLabel],
            ] as const
          ).map(([name, label]) => (
            <DateFilter
              key={name}
              id={`${idPrefix}-${name}`}
              label={label}
              value={search[name]}
              onChange={(date) => {
                onFilter({ [name]: date });
              }}
            />
          ))}
        </FilterRow>
        {!rangeValid && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: token.marginMD }}
            title={text.invalidRange}
          />
        )}
        <CancelOutcome
          cancel={cancel}
          success={text.cancelled}
          conflictMessage={text.conflict}
          failedMessage={text.cancelFailed}
          mayFocus={mayFocus}
        />
        <ListContent message={text.loadFailed} query={query} asked={rangeValid}>
          {(shown) => (
            <div ref={scrollRegion}>
              <Table<WithholdingCertificate>
                {...tableContent(shown, <NoData filtered={filtered}>{emptyText}</NoData>)}
                rowKey="id"
                columns={columns(query.data?.currency.minor_unit ?? 0)}
                // Its eight columns turn their heads to a second line before the table scrolls.
                scroll={{ x: true }}
                {...pageTableLook}
                {...(canUpdate && {
                  rowSelection: {
                    selectedRowKeys: selected,
                    preserveSelectedRowKeys: true,
                    onChange: (keys: React.Key[]) => {
                      setSelected(keys.map(String));
                    },
                    // AntD's own name is the same on every row.
                    getCheckboxProps: ({
                      customer,
                      customer_payment,
                      invoice,
                    }: WithholdingCertificate) => ({
                      'aria-label': text.selectRow(
                        customer_payment.number,
                        invoice.number,
                        customer.name,
                      ),
                    }),
                  },
                })}
                pagination={{
                  current: search.page,
                  pageSize: withholdingCertificatePageSize,
                  total: rangeValid ? (query.data?.total ?? 0) : 0,
                  showSizeChanger: false,
                  showTotal: (total) => text.total(total),
                  onChange: (page) => {
                    onSearch({ page });
                  },
                }}
              />
            </div>
          )}
        </ListContent>
        <ResultAnnouncement query={query} total={text.total} empty={emptyText} />
        <UnreceivedWithholdingCertificatesReport
          asOf={reportAsOf(search, new Date())}
          aboveLoaded={!query.isPending}
          onAsOf={(asOf) => void navigate({ search: (prev) => ({ ...prev, as_of: asOf }) })}
        />
      </Page>
      {receiving !== null && (
        <ReceiveWithholdingCertificatesDialog
          certificateIds={receiving.ids}
          correction={receiving.correction}
          onClose={() => {
            setReceiving(null);
          }}
          onReceived={(recorded) => {
            setSelected((current) => current.filter((id) => !recorded.includes(id)));
            stepBack(recorded.length);
          }}
        />
      )}
    </>
  );
}
