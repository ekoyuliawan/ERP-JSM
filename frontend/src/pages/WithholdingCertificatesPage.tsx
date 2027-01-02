import { ArrowCounterClockwiseIcon } from '@phosphor-icons/react/dist/csr/ArrowCounterClockwise';
import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { ClockIcon } from '@phosphor-icons/react/dist/csr/Clock';
import { getRouteApi, useLocation } from '@tanstack/react-router';
import { Button, ConfigProvider, Typography } from 'antd';
import { useCallback, useId, useMemo, useRef, useState } from 'react';

import { Amount } from '../components/Amount';
import { CancelOutcome } from '../components/CancelOutcome';
import {
  ChoiceFilter,
  type RefFilter,
  RefFilterSelect,
  refFilterValue,
} from '../components/ChoiceFilter';
import { ConfirmButton } from '../components/ConfirmButton';
import { CutText } from '../components/CutText';
import {
  dateColumn,
  type ListColumn,
  nameColumn,
  nothing,
  refColumn,
} from '../components/documentColumns';
import type { ActiveFilter } from '../components/FilterChips';
import { Forbidden } from '../components/Forbidden';
import { QueueTabs } from '../components/ListBar';
import { ListPage } from '../components/ListPage';
import type { ListRange } from '../components/ListRange';
import { RowLink } from '../components/ListTable';
import { ListNotices } from '../components/MasterList';
import { Page } from '../components/Page';
import { PageBar } from '../components/PageBar';
import { ReceiveWithholdingCertificatesDialog } from '../components/ReceiveWithholdingCertificatesDialog';
import { RequirePermission } from '../components/RequirePermission';
import { SelectionBar } from '../components/SelectionBar';
import { StatusLabel } from '../components/StatusLabel';
import { UnreceivedWithholdingCertificatesReport } from '../components/UnreceivedWithholdingCertificatesReport';
import { useActionFocus } from '../hooks/useActionFocus';
import { useMe } from '../hooks/useAuth';
import { useCodeRoom } from '../hooks/useCodeRoom';
import { useListSelection } from '../hooks/useListSelection';
import { usePageHelp } from '../hooks/useScreenShortcuts';
import {
  useCancelWithholdingReceipt,
  useWithholdingCertificateFilterOptions,
  useWithholdingCertificates,
} from '../hooks/useWithholdingCertificates';
import type { WithholdingCertificate } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount, sumAmounts } from '../lib/money';
import { emptiesLastPage } from '../lib/pagination';
import { can } from '../lib/permissions';
import { documentPage, documentPermission, sourceDocuments } from '../lib/sourceDocuments';
import {
  type WithholdingCertificateSearch,
  isWithholdingFiltered,
  isWithholdingRangeValid,
  reportAsOf,
  unreceivedReportAnchor,
  withholdingCertificatePageSize,
  withholdingCertificateSearchDefaults,
  withholdingCertificateStatusFilters,
} from '../lib/withholdingCertificateSearch';
import { listBarTheme } from '../theme';

const text = messages.withholdingCertificates;
const listText = messages.documentList;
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

const paymentDocument = ({ customer_payment }: WithholdingCertificate) =>
  documentPage(sourceDocuments.CUSTOMER_PAYMENT, customer_payment.id);
const paymentPage = (row: WithholdingCertificate) => paymentDocument(row).link;

const rowName = ({ customer_payment, invoice, customer }: WithholdingCertificate) =>
  text.rowName(customer_payment.number, invoice.number, customer.name);

/** The numbers a Bukti Potong had before a correction, each with its date. */
const replaced = ({ previous_numbers }: WithholdingCertificate) =>
  previous_numbers.map((previous) =>
    text.previousNumber(previous.number, formatDate(previous.received_date)),
  );

const columns = (
  codeRoom: number,
  minorUnit: number,
  opensPayments: boolean,
): readonly ListColumn<WithholdingCertificate>[] => [
  {
    key: 'payment',
    title: text.paymentLabel,
    width: 'code',
    least: codeRoom,
    folds: true,
    always: true,
    render: (row) =>
      opensPayments ? (
        <RowLink id={row.id} to={paymentPage(row)} isNumber>
          {row.customer_payment.number}
        </RowLink>
      ) : (
        <CutText whole={row.customer_payment.number} keepsEnd />
      ),
  },
  refColumn('customer', text.customerLabel, ({ customer }) => customer, {
    always: true,
    keepsName: true,
    readsCode: true,
  }),
  {
    ...dateColumn('withheld-date', text.withheldDateLabel, ({ withheld_date }) => withheld_date, {
      folds: true,
      // Room for the longer line of its heading.
      least: 128,
    }),
    width: 'date',
  },
  {
    key: 'status',
    title: text.statusLabel,
    width: 'status',
    words: ({ status }) => text.statuses[status],
    weight: 'medium',
    mark: true,
    lends: true,
    render: ({ status }) => (
      <StatusLabel {...statusLooks[status]} status={status}>
        {text.statuses[status]}
      </StatusLabel>
    ),
  },
  {
    ...nameColumn('invoice', text.invoiceLabel, ({ invoice }) => invoice.number, {
      isNumber: true,
      width: 'code',
    }),
    // The Kode of what was withheld from: whole, with the table scrolling sideways if it must.
    lends: true,
  },
  {
    key: 'amount',
    title: text.amountLabel,
    width: 'amount',
    align: 'right',
    always: true,
    words: ({ amount }) => formatAmount(amount, minorUnit),
    render: ({ amount }) => <Amount shown={formatAmount(amount, minorUnit)} />,
  },
  {
    key: 'number',
    title: text.numberLabel,
    width: 'reference',
    folds: true,
    words: (row) => [row.number ?? '', ...replaced(row)].join(' '),
    // The numbers it had before stand beside the one it has, on one line.
    render: (row) => {
      const before = replaced(row);
      if (row.number === null) {
        return nothing;
      }
      return (
        <CutText whole={[row.number, ...before].join(' · ')} more={before.length > 0}>
          <span>{row.number}</span>
          {before.map((line) => (
            <Typography.Text key={line} type="secondary">
              {' '}
              {line}
            </Typography.Text>
          ))}
        </CutText>
      );
    },
  },
  {
    ...dateColumn(
      'received-date',
      text.receivedDateLabel,
      ({ received_date }) => received_date ?? undefined,
      { folds: true },
    ),
    width: 'date',
  },
];

export function WithholdingCertificatesPage() {
  return (
    <RequirePermission permission="withholding_certificate.read">
      <WithholdingCertificates />
    </RequirePermission>
  );
}

function WithholdingCertificates() {
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  // The dialog keeps what was chosen when it opened: a reload after a refusal does not shrink it.
  const [receiving, setReceiving] = useState<{ correction: boolean; ids: string[] } | null>(null);
  const word = search.search.trim();
  const rangeValid = isWithholdingRangeValid(search);
  const query = useWithholdingCertificates(search, rangeValid);
  const options = useWithholdingCertificateFilterOptions();
  const cancel = useCancelWithholdingReceipt();
  const { sentFrom, mayFocus } = useActionFocus();
  // Which view is shown is in the address, so a link such as Beranda's opens the report.
  const reported = useLocation({ select: ({ hash }) => hash === unreceivedReportAnchor });
  // Only the rows of this page are known, and only they can be ticked: one that left the page on a
  // reload is not acted on unseen.
  const selection = useListSelection(
    JSON.stringify(search),
    rangeValid ? (query.data?.items ?? []) : [],
  );
  const selectAllId = useId();
  const codeRoom = useCodeRoom(
    (query.data?.items ?? []).map(({ customer_payment }) => customer_payment.number),
  );
  const minorUnit = query.data?.currency.minor_unit ?? 0;
  // A Penerimaan is opened only by a User who may read it, not led to a 403.
  const opensPayments =
    me.data !== undefined &&
    can(me.data, documentPermission(sourceDocuments.CUSTOMER_PAYMENT, 'read'));
  const shownColumns = useMemo(
    () => columns(codeRoom, minorUnit, opensPayments),
    [codeRoom, minorUnit, opensPayments],
  );
  // The tabs of one view leave with it: the focus on them goes to those of the other.
  const switched = useRef(false);
  const focusTab = useCallback((tabs: HTMLDivElement | null) => {
    if (tabs !== null && switched.current) {
      switched.current = false;
      tabs.querySelector<HTMLInputElement>('input:checked')?.focus();
    }
  }, []);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  // What the last cancelled receipt said, cleared once the User moves on.
  const forgetCancelled = () => {
    if (cancel.isSuccess) {
      cancel.reset();
    }
  };
  const tabs = (
    <div ref={focusTab}>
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
          switched.current = true;
          void navigate({
            search: (prev) => prev,
            hash: view === 'report' ? unreceivedReportAnchor : '',
          });
        }}
      />
    </div>
  );
  if (reported) {
    return (
      <UnreceivedView
        tabs={tabs}
        asOf={reportAsOf(search, new Date())}
        onAsOf={(asOf) =>
          void navigate({
            search: (prev) => ({ ...prev, as_of: asOf }),
            hash: unreceivedReportAnchor,
          })
        }
      />
    );
  }

  const onSearch = (change: Partial<WithholdingCertificateSearch>, replace = false) => {
    forgetCancelled();
    void navigate({ search: (prev) => ({ ...prev, ...change }), replace });
  };
  // A different filter has different pages, so it starts from the first.
  const filter = (change: Partial<WithholdingCertificateSearch>) => {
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
  const chosen = selection.selected;
  const chosenIds = chosen.map(({ id }) => id);
  // Only what the server takes is offered: a first Bukti Potong for those not yet received, a
  // corrected one for those waiting for it, and the cancellation of a receipt for those received.
  const allPending = chosen.every(({ status }) => status === 'PENDING');
  const allReceived = chosen.every(({ status }) => status === 'RECEIVED');
  const allWaiting = chosen.every(({ status }) => status === 'CORRECTION_PENDING');
  // One number of a Bukti Potong is of one Pelanggan.
  const oneCustomer = new Set(chosen.map(({ customer }) => customer.id)).size <= 1;
  const receivable = allPending || allWaiting;

  const range: ListRange = {
    label: text.dateRangeLabel,
    from: {
      id: 'withholding-certificate-date-from',
      label: text.dateFromLabel,
      value: search.date_from,
    },
    to: {
      id: 'withholding-certificate-date-to',
      label: text.dateToLabel,
      value: search.date_to,
    },
    onChange: ({ from = search.date_from, to = search.date_to }) => {
      filter({ date_from: from, date_to: to });
    },
  };
  const customer: RefFilter<'customer_id'> = {
    id: 'withholding-certificate-customer',
    label: text.customerLabel,
    all: text.allCustomers,
    field: 'customer_id',
    choices: options.data?.customers,
  };
  const activeFilters: ActiveFilter[] = [
    ...(search.customer_id === ''
      ? []
      : [
          {
            key: 'customer',
            label: text.customerLabel,
            value: refFilterValue(customer, search.customer_id),
            onRemove: () => {
              filter({ customer_id: '' });
            },
          },
        ]),
    ...(search.status === 'all'
      ? []
      : [
          {
            key: 'status',
            label: text.statusLabel,
            value: text.statuses[search.status],
            onRemove: () => {
              filter({ status: 'all' });
            },
          },
        ]),
  ];
  const narrowed = search.status !== 'all' || search.customer_id !== '';

  return (
    <>
      <ListPage<WithholdingCertificate>
        list="withholding-certificate"
        help={messages.help.certificates}
        text={text}
        loadFailed={text.loadFailed}
        create={undefined}
        query={query}
        columns={shownColumns}
        detail={opensPayments ? paymentPage : undefined}
        muted={() => false}
        lead={tabs}
        answers={
          <ListNotices>
            <CancelOutcome
              cancel={cancel}
              success={text.cancelled}
              conflictMessage={text.conflict}
              failedMessage={text.cancelFailed}
              mayFocus={mayFocus}
            />
          </ListNotices>
        }
        {...(canUpdate && {
          selection: {
            keys: selection.keys,
            onChange: (keys: string[]) => {
              forgetCancelled();
              selection.choose(keys);
            },
            rowCode: rowName,
            allId: selectAllId,
            bar: (
              <SelectionBar
                chosen={listText.chosen(chosen.length, text.noun)}
                total={formatAmount(sumAmounts(chosen.map(({ amount }) => amount)), minorUnit)}
                focusTo={selectAllId}
                onClear={() => {
                  selection.choose([]);
                }}
              >
                {!allReceived && !receivable && (
                  <Typography.Text>{text.mixedState}</Typography.Text>
                )}
                {receivable && !oneCustomer && (
                  <Typography.Text>{text.oneCustomer}</Typography.Text>
                )}
                {allReceived && (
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
                      selection.choose([]);
                      stepBack(chosenIds.length);
                    }}
                  >
                    {text.cancelReceipt}
                  </ConfirmButton>
                )}
                {allWaiting && oneCustomer && (
                  <Button
                    type="primary"
                    onClick={() => {
                      forgetCancelled();
                      setReceiving({ correction: true, ids: chosenIds });
                    }}
                  >
                    {text.receiveCorrection}
                  </Button>
                )}
                {allPending && oneCustomer && (
                  <Button
                    type="primary"
                    onClick={() => {
                      forgetCancelled();
                      setReceiving({ correction: false, ids: chosenIds });
                    }}
                  >
                    {text.receive}
                  </Button>
                )}
              </SelectionBar>
            ),
          },
        })}
        search={{
          word: search.search,
          ...(narrowed && {
            onWiden: () => {
              filter({ status: 'all', customer_id: '' });
            },
          }),
          datesIgnored: search.date_from !== '' || search.date_to !== '',
          onSearch: (typed) => {
            onSearch({ search: typed, page: 1 }, true);
          },
        }}
        sums={
          query.data === undefined || query.data.total === 0 || !rangeValid
            ? undefined
            : {
                counted: text.total(query.data.total),
                amounts: { amount: formatAmount(query.data.total_amount, minorUnit) },
              }
        }
        range={range}
        valid={rangeValid}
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
              id="withholding-certificate-status"
              label={text.statusLabel}
              value={search.status}
              options={statusOptions}
              onChange={(next) => {
                filter({
                  status:
                    withholdingCertificateStatusFilters.find((status) => status === next) ?? 'all',
                });
              }}
            />
          </>
        }
        activeFilters={activeFilters}
        filtered={word === '' ? isWithholdingFiltered(search) : narrowed}
        onClear={() => {
          filter({ ...withholdingCertificateSearchDefaults, as_of: search.as_of });
        }}
        page={search.page}
        pageSize={withholdingCertificatePageSize}
        onPage={(page) => {
          onSearch({ page });
        }}
      />
      {receiving !== null && (
        <ReceiveWithholdingCertificatesDialog
          certificateIds={receiving.ids}
          correction={receiving.correction}
          onClose={() => {
            setReceiving(null);
          }}
          onReceived={(recorded) => {
            selection.drop(recorded);
            stepBack(recorded.length);
          }}
        />
      )}
    </>
  );
}

/** The report of those not yet received, under the same tabs as the list. */
function UnreceivedView({
  tabs,
  asOf,
  onAsOf,
}: {
  tabs: React.ReactNode;
  asOf: string;
  onAsOf: (asOf: string) => void;
}) {
  usePageHelp(messages.help.certificates);
  return (
    <Page fill title={text.title}>
      <ConfigProvider theme={listBarTheme}>
        <PageBar>{tabs}</PageBar>
      </ConfigProvider>
      <UnreceivedWithholdingCertificatesReport asOf={asOf} onAsOf={onAsOf} />
    </Page>
  );
}
