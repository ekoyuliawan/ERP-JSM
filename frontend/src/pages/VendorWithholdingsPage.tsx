import { CheckCircleIcon } from '@phosphor-icons/react/dist/csr/CheckCircle';
import { ClockIcon } from '@phosphor-icons/react/dist/csr/Clock';
import { getRouteApi } from '@tanstack/react-router';
import { Alert, Button, Form, Table, type TableColumnsType } from 'antd';
import { useState } from 'react';

import { CancelOutcome } from '../components/CancelOutcome';
import { ConfirmButton } from '../components/ConfirmButton';
import { DateRangeFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { ListFoot } from '../components/ListFoot';
import { LoadedContent } from '../components/LoadedContent';
import { tableContent } from '../components/LoadOutline';
import { ListNotices } from '../components/MasterList';
import { NoData } from '../components/Page';
import { pageTableLook, wholeClass } from '../components/pageTable';
import { RecordVendorWithholdingDialog } from '../components/RecordVendorWithholdingDialog';
import { ReportPage } from '../components/ReportPage';
import { ReportSheet, growClass } from '../components/ReportSheet';
import { LongRange } from '../components/SheetWorkspace';
import { ReportName } from '../components/ReportTable';
import { RequirePermission } from '../components/RequirePermission';
import { ResultAnnouncement } from '../components/ResultAnnouncement';
import { SelectInput } from '../components/SelectInput';
import { StatusLabel } from '../components/StatusLabel';
import { SuccessMessage } from '../components/SuccessMessage';
import { useAPBillFilterOptions } from '../hooks/useAPBills';
import { useActionFocus } from '../hooks/useActionFocus';
import { useMe } from '../hooks/useAuth';
import { exportVendorWithholdings } from '../hooks/useReportExports';
import { useCancelVendorWithholding, useVendorWithholdings } from '../hooks/useVendorWithholdings';
import type { VendorWithholding, VendorWithholdingPage } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { listRows } from '../lib/queryState';
import { emptiesLastPage } from '../lib/pagination';
import { can } from '../lib/permissions';
import { sourceDocuments, documentPage } from '../lib/sourceDocuments';
import {
  type VendorWithholdingSearch,
  isVendorWithholdingFiltered,
  isVendorWithholdingRangeValid,
  vendorWithholdingFilterQuery,
  vendorWithholdingPageSize,
  vendorWithholdingRange,
  vendorWithholdingStates,
} from '../lib/vendorWithholdingSearch';
import { DocumentNumber } from '../components/DocumentNumber';
import { filterPopupWidth } from '../theme';

const text = messages.vendorWithholdings;
const { refLabel } = messages.documentForm;
const route = getRouteApi('/shell/purchasing/withholding-certificates');
const idPrefix = 'vendor-withholding';

const stateLabels = { all: text.allStates, pending: text.pending, recorded: text.recorded };
const stateOptions = vendorWithholdingStates.map((state) => ({
  value: state,
  label: stateLabels[state],
}));

function columns(minorUnit: number): TableColumnsType<VendorWithholding> {
  const amount = (value: string) => formatAmount(value, minorUnit);
  return [
    {
      title: text.vendorLabel,
      key: 'vendor',
      className: growClass,
      render: (_, { vendor }) => <ReportName>{refLabel(vendor.code, vendor.name)}</ReportName>,
    },
    {
      title: text.npwpLabel,
      key: 'npwp',
      render: (_, { npwp }) => <span className={wholeClass}>{npwp}</span>,
    },
    {
      title: text.postingDateLabel,
      key: 'posting-date',
      render: (_, { posting_date }) => (
        <span className={wholeClass}>{formatDate(posting_date)}</span>
      ),
    },
    {
      title: text.billLabel,
      key: 'bill',
      render: (_, { ap_bill_id, kind, bill_number }) => (
        <DocumentNumber
          page={documentPage(sourceDocuments[kind], ap_bill_id)}
          className={wholeClass}
        >
          {bill_number}
        </DocumentNumber>
      ),
    },
    {
      title: text.baseLabel,
      key: 'base',
      align: 'right',
      render: (_, { base }) => amount(base),
    },
    {
      title: text.pph23Label,
      key: 'pph23',
      align: 'right',
      render: (_, { pph23 }) => amount(pph23),
    },
    {
      title: text.numberLabel,
      key: 'number',
      render: (_, { certificate_number }) =>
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
    {
      title: text.dateLabel,
      key: 'date',
      render: (_, { certificate_date }) => (
        <span className={wholeClass}>
          {certificate_date === undefined ? '' : formatDate(certificate_date)}
        </span>
      ),
    },
  ];
}

/** The Dasar PPh 23 and PPh 23 of every match, under their columns. */
function TotalsRow({ data, selectable }: { data: VendorWithholdingPage; selectable: boolean }) {
  // Vendor, NPWP, Tanggal pembukuan and Tagihan, after the tick boxes where there are any.
  const lead = selectable ? 5 : 4;
  const amount = (value: string) => formatAmount(value, data.currency.minor_unit);
  return (
    <Table.Summary.Row>
      <Table.Summary.Cell index={0} colSpan={lead}>
        <strong>{text.totals}</strong>
      </Table.Summary.Cell>
      <Table.Summary.Cell index={lead} align="right">
        <strong>{amount(data.total_base)}</strong>
      </Table.Summary.Cell>
      <Table.Summary.Cell index={lead + 1} align="right">
        <strong>{amount(data.total_pph23)}</strong>
      </Table.Summary.Cell>
      <Table.Summary.Cell index={lead + 2} colSpan={2} />
    </Table.Summary.Row>
  );
}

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
  const [selected, setSelected] = useState<string[]>([]);
  const [recording, setRecording] = useState(false);
  const [recordedCount, setRecordedCount] = useState(0);
  const rangeValid = isVendorWithholdingRangeValid(search);
  const range = vendorWithholdingRange(search);
  const query = useVendorWithholdings(search, rangeValid);
  const options = useAPBillFilterOptions();
  const cancel = useCancelVendorWithholding();
  const { sentFrom, mayFocus } = useActionFocus();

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
  // A different filter or page shows different rows, so what was ticked is let go of.
  const onSearch = (change: Partial<VendorWithholdingSearch>) => {
    setSelected([]);
    forget();
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const onFilter = (change: Partial<VendorWithholdingSearch>) => {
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
  // Only the rows of this page are known, and only they can be ticked.
  const chosen = (query.data?.items ?? []).filter(({ ap_bill_id }) =>
    selected.includes(ap_bill_id),
  );
  const none = chosen.length === 0;
  const vendor = options.data?.vendors.find(({ id }) => id === search.vendor_id);
  const { filterValue } = messages.documentList;
  const printed = [
    vendor && filterValue(text.vendorLabel, refLabel(vendor.code, vendor.name)),
    search.state !== 'all' && filterValue(text.stateLabel, stateLabels[search.state]),
    filterValue(
      text.postingDateLabel,
      `${formatDate(range.posting_date_from)} – ${formatDate(range.posting_date_to)}`,
    ),
  ];
  const allRecorded = chosen.every(({ certificate_number }) => certificate_number !== undefined);
  const noneRecorded = chosen.every(({ certificate_number }) => certificate_number === undefined);
  const oneVendor = new Set(chosen.map(({ vendor }) => vendor.id)).size <= 1;
  const filtered = isVendorWithholdingFiltered(search);
  const emptyText = filtered ? text.emptyFiltered : text.empty;

  const actions = (
    <>
      {!none && <span>{text.selectedCount(chosen.length)}</span>}
      {canUpdate && none && (query.data?.items.length ?? 0) > 0 && <span>{text.tickFirst}</span>}
      {!oneVendor && noneRecorded && <span>{text.oneVendor}</span>}
      {!allRecorded && !noneRecorded && <span>{text.mixedState}</span>}
      <ExcelExportButton
        download={() => exportVendorWithholdings(vendorWithholdingFilterQuery(search))}
        disabled={!rangeValid || query.data === undefined}
      />
      {canUpdate && (
        <>
          <ConfirmButton
            danger
            title={text.cancelRecordTitle(chosen.length)}
            description={text.cancelConfirm(chosen.length)}
            confirmLabel={text.cancelRecord}
            cancelLabel={text.cancel}
            onConfirm={async (button) => {
              sentFrom(button);
              forget();
              await cancel.mutateAsync(chosen.map(({ ap_bill_id }) => ap_bill_id));
              setSelected([]);
              stepBack(chosen.length);
            }}
            disabled={none || !allRecorded}
          >
            {text.cancelRecord}
          </ConfirmButton>
          <Button
            type="primary"
            disabled={none || !noneRecorded || !oneVendor}
            onClick={() => {
              forget();
              setRecording(true);
            }}
          >
            {text.record}
          </Button>
        </>
      )}
    </>
  );

  return (
    <>
      <ReportPage
        title={text.title}
        actions={actions}
        choices={printed}
        filters={
          <>
            <Form.Item label={text.vendorLabel} htmlFor={`${idPrefix}-vendor-filter`}>
              <SelectInput
                id={`${idPrefix}-vendor-filter`}
                aria-label={text.vendorLabel}
                popupMatchSelectWidth={filterPopupWidth}
                style={{ minWidth: 240 }}
                showSearch={{ optionFilterProp: 'label' }}
                value={search.vendor_id}
                options={[
                  { value: '', label: text.allVendors },
                  ...(options.data?.vendors ?? []).map(({ id, code, name }) => ({
                    value: id,
                    label: refLabel(code, name),
                  })),
                ]}
                onChange={(vendorId: string) => {
                  onFilter({ vendor_id: vendorId });
                }}
              />
            </Form.Item>
            <Form.Item label={text.stateLabel} htmlFor={`${idPrefix}-state-filter`}>
              <SelectInput
                id={`${idPrefix}-state-filter`}
                aria-label={text.stateLabel}
                popupMatchSelectWidth={filterPopupWidth}
                style={{ minWidth: 160 }}
                value={search.state}
                options={stateOptions}
                onChange={(state: VendorWithholdingSearch['state']) => {
                  onFilter({ state });
                }}
              />
            </Form.Item>
            <LongRange>
              <DateRangeFilter
                label={text.postingDateLabel}
                resetKey=""
                from={{
                  id: `${idPrefix}-date-from`,
                  label: text.postingDateFromLabel,
                  placeholder: messages.documentForm.rangeFrom,
                  value: range.posting_date_from,
                  onChange: (date) => {
                    onFilter({ posting_date_from: date });
                  },
                }}
                to={{
                  id: `${idPrefix}-date-to`,
                  label: text.postingDateToLabel,
                  placeholder: messages.documentForm.rangeTo,
                  value: range.posting_date_to,
                  onChange: (date) => {
                    onFilter({ posting_date_to: date });
                  },
                }}
                onRange={(from, to) => {
                  onFilter({ posting_date_from: from, posting_date_to: to });
                }}
              />
            </LongRange>
          </>
        }
      >
        <ListNotices>
          {!rangeValid && <Alert type="warning" showIcon title={text.invalidRange} />}
          {recordedCount > 0 && <SuccessMessage message={text.recordSucceeded(recordedCount)} />}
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
                <Table<VendorWithholding>
                  {...tableContent(
                    {
                      dataSource: rangeValid ? listRows(query) : [],
                      loading: rangeValid && loading,
                    },
                    <NoData filtered={filtered}>{emptyText}</NoData>,
                  )}
                  rowKey="ap_bill_id"
                  columns={columns(query.data?.currency.minor_unit ?? 0)}
                  scroll={{ x: true }}
                  {...pageTableLook}
                  {...(canUpdate && {
                    rowSelection: {
                      selectedRowKeys: selected,
                      onChange: (keys: React.Key[]) => {
                        setSelected(keys.map(String));
                      },
                      // AntD's own name is the same on every row.
                      getCheckboxProps: ({ bill_number, vendor }: VendorWithholding) => ({
                        'aria-label': text.selectRow(bill_number, vendor.name),
                      }),
                    },
                  })}
                  summary={() =>
                    rangeValid && query.data !== undefined && query.data.items.length > 0 ? (
                      <Table.Summary>
                        <TotalsRow data={query.data} selectable={canUpdate} />
                      </Table.Summary>
                    ) : null
                  }
                  pagination={false}
                />
              </ReportSheet>
              {rangeValid && (query.data?.total ?? 0) > 0 && (
                <ListFoot
                  page={search.page}
                  pageSize={vendorWithholdingPageSize}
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
      </ReportPage>
      {recording && (
        <RecordVendorWithholdingDialog
          billIds={chosen.map(({ ap_bill_id }) => ap_bill_id)}
          onClose={() => {
            setRecording(false);
          }}
          onRecorded={(ids) => {
            setSelected([]);
            setRecordedCount(ids.length);
            stepBack(ids.length);
          }}
        />
      )}
    </>
  );
}
