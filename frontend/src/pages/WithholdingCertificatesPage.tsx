import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { ClockIcon } from '@phosphor-icons/react/dist/csr/Clock';
import { getRouteApi, useLocation } from '@tanstack/react-router';
import {
  Alert,
  Button,
  ConfigProvider,
  Form,
  Table,
  Typography,
  type TableColumnsType,
} from 'antd';
import { useState } from 'react';

import { CancelOutcome } from '../components/CancelOutcome';
import { ConfirmButton } from '../components/ConfirmButton';
import { CutText } from '../components/CutText';
import { DateRangeFilter } from '../components/DateFilter';
import { FilterRow } from '../components/FilterRow';
import { Forbidden } from '../components/Forbidden';
import { FilterBar } from '../components/FilterBar';
import { QueueTabs } from '../components/ListBar';
import { PageBar } from '../components/PageBar';
import { ListFoot } from '../components/ListFoot';
import { LoadedContent } from '../components/LoadedContent';
import { tableContent } from '../components/LoadOutline';
import { ListNotices } from '../components/MasterList';
import { NoData, Page } from '../components/Page';
import { pageTableLook, wholeClass } from '../components/pageTable';
import { ReceiveWithholdingCertificatesDialog } from '../components/ReceiveWithholdingCertificatesDialog';
import { ReportSheet, foldingListHeadClass, growClass } from '../components/ReportSheet';
import { ReportName } from '../components/ReportTable';
import { RequirePermission } from '../components/RequirePermission';
import { ResultAnnouncement } from '../components/ResultAnnouncement';
import { StatusLabel } from '../components/StatusLabel';
import { UnreceivedWithholdingCertificatesReport } from '../components/UnreceivedWithholdingCertificatesReport';
import { usePageHelp } from '../hooks/useScreenShortcuts';
import { useMe } from '../hooks/useAuth';
import {
  useCancelWithholdingReceipt,
  useWithholdingCertificateFilterOptions,
  useWithholdingCertificates,
} from '../hooks/useWithholdingCertificates';
import { useActionFocus } from '../hooks/useActionFocus';
import type { WithholdingCertificate } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { emptiesLastPage } from '../lib/pagination';
import { can } from '../lib/permissions';
import { listRows } from '../lib/queryState';
import {
  type WithholdingCertificateSearch,
  isWithholdingFiltered,
  isWithholdingRangeValid,
  reportAsOf,
  unreceivedReportAnchor,
  withholdingCertificatePageSize,
  withholdingCertificateStatusFilters,
} from '../lib/withholdingCertificateSearch';
import { SelectInput } from '../components/SelectInput';
import { filterPopupWidth, listBarTheme } from '../theme';
import { FocusableText } from '../components/FocusableText';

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

/** A long head on two lines, its last two words together, which leaves its width to the Pelanggan. */
const foldedHead = (label: string) => (
  <span className={foldingListHeadClass}>{label.replace(/ (\S+)$/, '\u00a0$1')}</span>
);

function columns(minorUnit: number): TableColumnsType<WithholdingCertificate> {
  return [
    {
      title: foldedHead(text.withheldDateLabel),
      key: 'withheld-date',
      render: (_, { withheld_date }) => (
        <span className={wholeClass}>{formatDate(withheld_date)}</span>
      ),
    },
    {
      title: text.customerLabel,
      key: 'customer',
      className: growClass,
      // By its name, as in the lists of documents; the code is in the whole, which is also what is
      // read out and printed.
      render: (_, { customer }) => (
        <ReportName>
          <CutText whole={refLabel(customer.code, customer.name)} more>
            {customer.name}
          </CutText>
        </ReportName>
      ),
    },
    {
      title: <span className={foldingListHeadClass}>{text.paymentLabel}</span>,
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
      title: foldedHead(text.numberLabel),
      key: 'number',
      // The numbers it had before stand beside the one it has, on one line.
      render: (_, { number, previous_numbers }) => {
        const before = previous_numbers.map((previous) =>
          text.previousNumber(previous.number, formatDate(previous.received_date)),
        );
        const numbers = (
          <ReportName short whole={[number ?? '', ...before].join(' · ')}>
            <span>{number ?? ''}</span>
            {before.map((line) => (
              <Typography.Text key={line} type="secondary">
                {' '}
                {line}
              </Typography.Text>
            ))}
          </ReportName>
        );
        // A User who cannot tick has nothing else in the row to rest the keyboard on.
        return before.length > 0 ? <FocusableText>{numbers}</FocusableText> : numbers;
      },
    },
    {
      title: foldedHead(text.receivedDateLabel),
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
  usePageHelp(messages.help.certificates);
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
  // Which view is shown is in the address, so a link such as Beranda's opens the report.
  const reported = useLocation({ select: ({ hash }) => hash === unreceivedReportAnchor });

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
  const { filterValue } = messages.documentList;
  const customer = options.data?.customers.find(({ id }) => id === search.customer_id);
  const printed = [
    customer && filterValue(text.customerLabel, refLabel(customer.code, customer.name)),
    search.status !== 'all' && filterValue(text.statusLabel, text.statuses[search.status]),
    search.date_from && filterValue(text.dateFromLabel, formatDate(search.date_from)),
    search.date_to && filterValue(text.dateToLabel, formatDate(search.date_to)),
  ];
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
      {none && (query.data?.items.length ?? 0) > 0 && <span>{text.tickFirst}</span>}
      {!allReceived && !noneReceived && <span>{text.mixedState}</span>}
      <ConfirmButton
        danger
        title={text.cancelReceiptTitle(chosen.length)}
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
      <Page fill title={text.title} {...(canUpdate && !reported && { actions })}>
        <ConfigProvider theme={listBarTheme}>
          <PageBar>
            <QueueTabs
              label={text.views}
              value={reported ? 'report' : 'list'}
              options={[
                { value: 'list', label: text.listView },
                { value: 'report', label: text.reportView },
              ]}
              onChange={(view) => {
                // What was said of a cancel is not said again on the way back.
                forgetCancelled();
                void navigate({
                  search: (prev) => prev,
                  hash: view === 'report' ? unreceivedReportAnchor : '',
                });
              }}
            />
          </PageBar>
        </ConfigProvider>
        {reported ? (
          <UnreceivedWithholdingCertificatesReport
            asOf={reportAsOf(search, new Date())}
            onAsOf={(asOf) =>
              void navigate({
                search: (prev) => ({ ...prev, as_of: asOf }),
                hash: unreceivedReportAnchor,
              })
            }
          />
        ) : (
          <>
            <FilterBar choices={printed}>
              <FilterRow flush>
                <Form.Item label={text.customerLabel} htmlFor={`${idPrefix}-customer-filter`}>
                  <SelectInput
                    id={`${idPrefix}-customer-filter`}
                    aria-label={text.customerLabel}
                    popupMatchSelectWidth={filterPopupWidth}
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
                    popupMatchSelectWidth={filterPopupWidth}
                    style={{ minWidth: 200 }}
                    value={search.status}
                    options={statusOptions}
                    onChange={(status: WithholdingCertificateSearch['status']) => {
                      onFilter({ status });
                    }}
                  />
                </Form.Item>
                <DateRangeFilter
                  label={text.dateRangeLabel}
                  resetKey=""
                  from={{
                    id: `${idPrefix}-date_from`,
                    label: text.dateFromLabel,
                    placeholder: messages.documentForm.rangeFrom,
                    value: search.date_from,
                    onChange: (date) => {
                      onFilter({ date_from: date });
                    },
                  }}
                  to={{
                    id: `${idPrefix}-date_to`,
                    label: text.dateToLabel,
                    placeholder: messages.documentForm.rangeTo,
                    value: search.date_to,
                    onChange: (date) => {
                      onFilter({ date_to: date });
                    },
                  }}
                  onRange={(date_from, date_to) => {
                    onFilter({ date_from, date_to });
                  }}
                />
              </FilterRow>
            </FilterBar>
            <ListNotices>
              {!rangeValid && <Alert type="warning" showIcon title={text.invalidRange} />}
              <CancelOutcome
                cancel={cancel}
                success={text.cancelled}
                conflictMessage={text.conflict}
                failedMessage={text.cancelFailed}
                mayFocus={mayFocus}
              />
            </ListNotices>
            <LoadedContent fill message={text.loadFailed} query={query}>
              {(loading) => (
                <>
                  <ReportSheet label={text.title}>
                    <Table<WithholdingCertificate>
                      {...tableContent(
                        {
                          dataSource: rangeValid ? listRows(query) : [],
                          loading: rangeValid && loading,
                        },
                        <NoData filtered={filtered}>{emptyText}</NoData>,
                      )}
                      rowKey="id"
                      columns={columns(query.data?.currency.minor_unit ?? 0)}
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
                      pagination={false}
                    />
                  </ReportSheet>
                  {rangeValid && (query.data?.total ?? 0) > 0 && (
                    <ListFoot
                      page={search.page}
                      pageSize={withholdingCertificatePageSize}
                      total={query.data?.total ?? 0}
                      totalText={text.total}
                      onPage={(page) => {
                        onSearch({ page });
                      }}
                      keys={false}
                    />
                  )}
                </>
              )}
            </LoadedContent>
            <ResultAnnouncement query={query} total={text.total} empty={emptyText} />
          </>
        )}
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
