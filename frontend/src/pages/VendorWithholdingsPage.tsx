import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { ClockIcon } from '@phosphor-icons/react/dist/csr/Clock';
import { getRouteApi } from '@tanstack/react-router';
import { Button, Typography } from 'antd';
import { useId, useMemo, useState } from 'react';

import { Amount } from '../components/Amount';
import { CancelOutcome } from '../components/CancelOutcome';
import { type RefFilter, RefFilterSelect, refFilterValue } from '../components/ChoiceFilter';
import { ConfirmButton } from '../components/ConfirmButton';
import { dateColumn, type ListColumn, refColumn } from '../components/documentColumns';
import { ExcelExportButton } from '../components/ExcelExportButton';
import type { ActiveFilter } from '../components/FilterChips';
import { Forbidden } from '../components/Forbidden';
import { ListPage } from '../components/ListPage';
import type { ListRange } from '../components/ListRange';
import { RowLink } from '../components/ListTable';
import { ListNotices } from '../components/MasterList';
import { RecordVendorWithholdingDialog } from '../components/RecordVendorWithholdingDialog';
import { RequirePermission } from '../components/RequirePermission';
import { SelectionBar } from '../components/SelectionBar';
import { StatusLabel } from '../components/StatusLabel';
import { SuccessMessage } from '../components/SuccessMessage';
import { useAPBillFilterOptions } from '../hooks/useAPBills';
import { useActionFocus } from '../hooks/useActionFocus';
import { useMe } from '../hooks/useAuth';
import { useCodeRoom } from '../hooks/useCodeRoom';
import { useListSelection } from '../hooks/useListSelection';
import { exportVendorWithholdings } from '../hooks/useReportExports';
import {
  useCancelVendorWithholding,
  useVendorWithholdings,
  type VendorWithholdingRow,
} from '../hooks/useVendorWithholdings';
import { PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { formatAmount, sumAmounts } from '../lib/money';
import { emptiesLastPage } from '../lib/pagination';
import { can } from '../lib/permissions';
import { documentPage, sourceDocuments } from '../lib/sourceDocuments';
import {
  type VendorWithholdingSearch,
  isVendorWithholdingFiltered,
  isVendorWithholdingRangeValid,
  vendorWithholdingFilterQuery,
  vendorWithholdingPageSize,
  vendorWithholdingRange,
  vendorWithholdingSearchDefaults,
  vendorWithholdingStates,
} from '../lib/vendorWithholdingSearch';

const text = messages.vendorWithholdings;
const listText = messages.documentList;
const route = getRouteApi('/shell/purchasing/withholding-certificates');

// The work waiting here is the Bukti Potong not made yet, so the states are the queues.
const stateLabels = { all: text.allStates, pending: text.pending, recorded: text.recorded };
const stateQueues = vendorWithholdingStates.map((state) => ({
  value: state,
  label: stateLabels[state],
}));

const billPage = ({ ap_bill_id, kind }: VendorWithholdingRow) =>
  documentPage(sourceDocuments[kind], ap_bill_id).link;

const rowName = ({ bill_number, vendor }: VendorWithholdingRow) =>
  text.rowName(bill_number, vendor.name);

const columns = (
  codeRoom: number,
  minorUnit: number,
): readonly ListColumn<VendorWithholdingRow>[] => {
  const amount = (
    key: string,
    title: string,
    of: (row: VendorWithholdingRow) => string,
  ): ListColumn<VendorWithholdingRow> => ({
    key,
    title,
    width: 'amount',
    align: 'right',
    always: true,
    words: (row) => formatAmount(of(row), minorUnit),
    render: (row) => <Amount shown={formatAmount(of(row), minorUnit)} />,
  });
  return [
    {
      key: 'bill',
      title: text.billLabel,
      width: 'code',
      least: codeRoom,
      always: true,
      render: (row) => (
        <RowLink id={row.id} to={billPage(row)} isNumber>
          {row.bill_number}
        </RowLink>
      ),
    },
    refColumn('vendor', text.vendorLabel, ({ vendor }) => vendor, {
      always: true,
      keepsName: true,
      readsCode: true,
    }),
    {
      key: 'npwp',
      title: text.npwpLabel,
      width: 'taxId',
      render: ({ npwp }) => npwp,
    },
    dateColumn('posting-date', text.postingDateLabel, ({ posting_date }) => posting_date),
    amount('base', text.baseLabel, ({ base }) => base),
    amount('pph23', text.pph23Label, ({ pph23 }) => pph23),
    {
      key: 'number',
      title: text.numberLabel,
      width: 'reference',
      // Room for its heading, which is longer than most numbers.
      least: 160,
      words: ({ certificate_number }) => certificate_number ?? text.pending,
      weight: 'medium',
      mark: true,
      lends: true,
      render: ({ certificate_number }) =>
        certificate_number === undefined ? (
          <StatusLabel Icon={ClockIcon} tone="attention" status="pending">
            {text.pending}
          </StatusLabel>
        ) : (
          <StatusLabel Icon={CheckCircleIcon} tone="posted" status="recorded">
            {certificate_number}
          </StatusLabel>
        ),
    },
    dateColumn('date', text.dateLabel, ({ certificate_date }) => certificate_date),
  ];
};

export function VendorWithholdingsPage() {
  return (
    <RequirePermission permission="ap_bill.read">
      <VendorWithholdings />
    </RequirePermission>
  );
}

function VendorWithholdings() {
  const me = useMe();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const [recording, setRecording] = useState(false);
  const [recordedCount, setRecordedCount] = useState(0);
  const rangeValid = isVendorWithholdingRangeValid(search);
  const dates = vendorWithholdingRange(search);
  const query = useVendorWithholdings(search, rangeValid);
  const options = useAPBillFilterOptions();
  const cancel = useCancelVendorWithholding();
  const { sentFrom, mayFocus } = useActionFocus();
  // Only the rows of this page are known, and only they can be ticked.
  const selection = useListSelection(
    JSON.stringify(search),
    rangeValid ? (query.data?.items ?? []) : [],
  );
  const selectAllId = useId();
  const codeRoom = useCodeRoom((query.data?.items ?? []).map(({ bill_number }) => bill_number));
  const minorUnit = query.data?.currency.minor_unit ?? 0;
  const shownColumns = useMemo(() => columns(codeRoom, minorUnit), [codeRoom, minorUnit]);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  // What the last action said, cleared once the User moves on.
  const forget = () => {
    setRecordedCount(0);
    if (cancel.isSuccess) {
      cancel.reset();
    }
  };
  const onSearch = (change: Partial<VendorWithholdingSearch>, replace = false) => {
    forget();
    void navigate({ search: (prev) => ({ ...prev, ...change }), replace });
  };
  // A different filter has different pages, so it starts from the first.
  const filter = (change: Partial<VendorWithholdingSearch>) => {
    onSearch({ ...change, page: 1 });
  };
  // Rows recorded or cancelled leave a filter by state; a last page they empty is stepped back from.
  const stepBack = (changed: number) => {
    const shown = {
      page: search.page,
      pageSize: vendorWithholdingPageSize,
      total: query.data?.total ?? 0,
    };
    if (search.state !== 'all' && emptiesLastPage(shown, changed)) {
      // Saved, though the dialog that recorded it has not closed yet: nothing to ask about.
      void navigate({
        search: (prev) => ({ ...prev, page: search.page - 1 }),
        replace: true,
        ignoreBlocker: true,
      });
    }
  };
  const canUpdate = me.data !== undefined && can(me.data, 'vendor_withholding_certificate.update');
  const chosen = selection.selected;
  const allRecorded = chosen.every(({ certificate_number }) => certificate_number !== undefined);
  const noneRecorded = chosen.every(({ certificate_number }) => certificate_number === undefined);
  const oneVendor = new Set(chosen.map(({ vendor }) => vendor.id)).size <= 1;

  const range: ListRange = {
    label: text.postingDateLabel,
    from: {
      id: 'vendor-withholding-date-from',
      label: text.postingDateFromLabel,
      value: dates.posting_date_from,
    },
    to: {
      id: 'vendor-withholding-date-to',
      label: text.postingDateToLabel,
      value: dates.posting_date_to,
    },
    onChange: ({ from = search.posting_date_from, to = search.posting_date_to }) => {
      filter({ posting_date_from: from, posting_date_to: to });
    },
    // Emptied, it would say the current month again.
    liftable: false,
  };
  const vendor: RefFilter<'vendor_id'> = {
    id: 'vendor-withholding-vendor',
    label: text.vendorLabel,
    all: text.allVendors,
    field: 'vendor_id',
    choices: options.data?.vendors,
  };
  const activeFilters: ActiveFilter[] = [
    ...(search.vendor_id === ''
      ? []
      : [
          {
            key: 'vendor',
            label: text.vendorLabel,
            value: refFilterValue(vendor, search.vendor_id),
            onRemove: () => {
              filter({ vendor_id: '' });
            },
          },
        ]),
  ];
  const narrowed = isVendorWithholdingFiltered(search);
  // A queue with nothing waiting was not emptied by a filter.
  const onlyQueue =
    search.state !== 'all' && !isVendorWithholdingFiltered({ ...search, state: 'all' });

  return (
    <>
      <ListPage<VendorWithholdingRow>
        list="vendor-withholding"
        text={{
          ...text,
          emptyQueue: onlyQueue ? text.emptyQueue(stateLabels[search.state]) : undefined,
        }}
        loadFailed={text.loadFailed}
        create={undefined}
        query={query}
        columns={shownColumns}
        detail={billPage}
        muted={() => false}
        queue={{
          value: search.state,
          options: stateQueues,
          onChange: (next) => {
            filter({ state: vendorWithholdingStates.find((state) => state === next) ?? 'all' });
          },
        }}
        actions={
          <ExcelExportButton
            download={() => exportVendorWithholdings(vendorWithholdingFilterQuery(search))}
            disabled={!rangeValid || query.data === undefined}
          />
        }
        answers={
          <ListNotices>
            {recordedCount > 0 && <SuccessMessage message={text.recordSucceeded(recordedCount)} />}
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
              forget();
              selection.choose(keys);
            },
            rowCode: rowName,
            allId: selectAllId,
            bar: (
              <SelectionBar
                chosen={listText.chosen(chosen.length, text.noun)}
                // Not the bills' Total: what was withheld from them.
                totalLabel={text.pph23Label}
                total={formatAmount(sumAmounts(chosen.map(({ pph23 }) => pph23)), minorUnit)}
                focusTo={selectAllId}
                onClear={() => {
                  selection.choose([]);
                }}
              >
                {!oneVendor && noneRecorded && <Typography.Text>{text.oneVendor}</Typography.Text>}
                {!allRecorded && !noneRecorded && (
                  <Typography.Text>{text.mixedState}</Typography.Text>
                )}
                {allRecorded && (
                  <ConfirmButton
                    danger
                    title={text.cancelRecordTitle(chosen.length)}
                    description={text.cancelConfirm(chosen.length)}
                    confirmLabel={text.cancelRecord}
                    cancelLabel={text.cancel}
                    onConfirm={async (button) => {
                      sentFrom(button);
                      forget();
                      await cancel.mutateAsync(selection.keys);
                      selection.choose([]);
                      stepBack(chosen.length);
                    }}
                  >
                    {text.cancelRecord}
                  </ConfirmButton>
                )}
                {noneRecorded && oneVendor && (
                  <Button
                    type="primary"
                    onClick={() => {
                      forget();
                      setRecording(true);
                    }}
                  >
                    {text.record}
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
              filter({ vendor_id: '', state: 'all' });
            },
          }),
          datesIgnored: true,
          onSearch: (typed) => {
            onSearch({ search: typed, page: 1 }, true);
          },
        }}
        sums={
          query.data === undefined || query.data.total === 0 || !rangeValid
            ? undefined
            : {
                counted: text.total(query.data.total),
                amounts: {
                  base: formatAmount(query.data.total_base, minorUnit),
                  pph23: formatAmount(query.data.total_pph23, minorUnit),
                },
              }
        }
        range={range}
        valid={rangeValid}
        filters={
          <RefFilterSelect
            filter={vendor}
            value={search.vendor_id}
            onChange={(id) => {
              filter({ vendor_id: id });
            }}
          />
        }
        activeFilters={activeFilters}
        filtered={narrowed && !onlyQueue}
        onClear={() => {
          filter(vendorWithholdingSearchDefaults);
        }}
        page={search.page}
        pageSize={vendorWithholdingPageSize}
        onPage={(page) => {
          onSearch({ page });
        }}
      />
      {recording && (
        <RecordVendorWithholdingDialog
          billIds={selection.keys}
          onClose={() => {
            setRecording(false);
          }}
          onRecorded={(ids) => {
            selection.choose([]);
            setRecordedCount(ids.length);
            stepBack(ids.length);
          }}
        />
      )}
    </>
  );
}
