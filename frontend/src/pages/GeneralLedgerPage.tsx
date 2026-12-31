import { getRouteApi } from '@tanstack/react-router';
import { Alert, Pagination } from 'antd';

import { AccountFilter } from '../components/AccountFilter';
import { CostCenterFilter } from '../components/CostCenterFilter';
import { ReportRangeFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { GeneralLedgerTable } from '../components/GeneralLedgerTable';
import { LoadedContent } from '../components/LoadedContent';
import { NoData } from '../components/Page';
import { PrintLink } from '../components/PrintLink';
import { ReportNotice } from '../components/ReportNotice';
import { ReportPage } from '../components/ReportPage';
import { pagerClass, ReportSheet } from '../components/ReportSheet';
import { RequirePermission } from '../components/RequirePermission';
import { usePrintKey } from '../hooks/usePrintKey';
import { usePrinting } from '../hooks/usePrinting';
import { useGeneralLedger, useGeneralLedgerOptions } from '../hooks/useReports';
import { exportGeneralLedger } from '../hooks/useReportExports';
import type { GeneralLedger } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDateRange } from '../lib/dates';
import { messages } from '../lib/messages';
import {
  type GeneralLedgerSearch,
  generalLedgerFilter,
  generalLedgerPageSize,
  generalLedgerPrintSearchSchema,
  generalLedgerQuery,
  isRangeValid,
  reportRange,
} from '../lib/reportSearch';

const text = messages.reports;
const route = getRouteApi('/shell/finance/general-ledger');

export function GeneralLedgerPage() {
  return (
    <RequirePermission permission="journal_entry.read">
      <GeneralLedgerContent />
    </RequirePermission>
  );
}

function GeneralLedgerContent() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const options = useGeneralLedgerOptions();
  const range = reportRange(search, new Date());
  const rangeValid = isRangeValid(range);
  const chosen = search.account_id !== '';
  const ledger = useGeneralLedger(generalLedgerQuery(search, range), chosen && rangeValid);
  const printable = chosen && rangeValid && ledger.data !== undefined;
  const printLink = usePrintKey();

  if (
    options.error instanceof PermissionDeniedError ||
    ledger.error instanceof PermissionDeniedError
  ) {
    return <Forbidden />;
  }

  const period = formatDateRange(range.date_from, range.date_to);
  const account = options.data?.accounts.find(({ id }) => id === search.account_id);
  const costCenter = options.data?.cost_centers.find(({ id }) => id === search.cost_center_id);
  const filterValue = messages.documentList.filterValue;
  // Of a long ledger paper holds the page on screen, between the balances of the whole range.
  const firstShown = (search.page - 1) * generalLedgerPageSize + 1;
  const linesShown =
    ledger.data !== undefined && ledger.data.total > ledger.data.items.length
      ? text.linesShown(firstShown, firstShown + ledger.data.items.length - 1, ledger.data.total)
      : undefined;

  // A different filter has different pages, so it starts from the first.
  const refine = (change: Partial<GeneralLedgerSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change, page: 1 }) });
  };

  return (
    <ReportPage
      title={text.generalLedgerTitle}
      subtitle={
        ledger.data === undefined ? period : text.subtitle(period, ledger.data.currency.code)
      }
      choices={[
        account && filterValue(text.accountLabel, text.refLabel(account.code, account.name)),
        costCenter &&
          filterValue(text.costCenterLabel, text.refLabel(costCenter.code, costCenter.name)),
        linesShown,
      ]}
      actions={
        <>
          <ExcelExportButton
            download={() => exportGeneralLedger(generalLedgerFilter(search, range))}
            disabled={!printable}
          />
          <PrintLink
            ref={printLink}
            to="/print/finance/general-ledger"
            search={generalLedgerPrintSearchSchema.parse(search)}
            disabled={!printable}
          />
        </>
      }
      options={options}
      filters={
        <>
          <AccountFilter
            id="general-ledger-account"
            value={search.account_id}
            choices={options.data?.accounts ?? []}
            loading={options.isPending}
            onChange={(accountId) => {
              refine({ account_id: accountId });
            }}
          />
          <ReportRangeFilter idPrefix="general-ledger" range={range} onChange={refine} />
          <CostCenterFilter
            id="general-ledger-cost-center"
            value={search.cost_center_id}
            choices={options.data?.cost_centers ?? []}
            loading={options.isPending}
            onChange={(costCenterId) => {
              refine({ cost_center_id: costCenterId });
            }}
          />
        </>
      }
      note={text.cumulativeNote}
    >
      {!rangeValid && (
        <ReportNotice>
          <Alert type="warning" showIcon title={text.invalidRange} />
        </ReportNotice>
      )}
      {!chosen
        ? // Not once the Accounts could not be loaded, where there is none to choose.
          (options.data !== undefined || options.errorUpdateCount === 0) && (
            <NoData filtered={false}>{text.chooseAccount}</NoData>
          )
        : rangeValid && (
            <LoadedContent fill message={text.loadFailed} query={ledger}>
              {(loading) => (
                <LedgerSheet
                  ledger={ledger.data}
                  loading={loading}
                  page={search.page}
                  onPage={(page) => {
                    void navigate({ search: (prev) => ({ ...prev, page }) });
                  }}
                />
              )}
            </LoadedContent>
          )}
    </ReportPage>
  );
}

interface LedgerSheetProps {
  ledger: GeneralLedger | undefined;
  loading: boolean;
  page: number;
  onPage: (page: number) => void;
}

/** The lines under the opening balance, and at the foot the closing balance and the pages. */
function LedgerSheet({ ledger, loading, page, onPage }: LedgerSheetProps) {
  const before = (page - 1) * generalLedgerPageSize;
  // A foot repeats on every sheet of paper, so there the closing balance is a row instead, and
  // only after the last line of the range: an earlier page of the list does not reach it.
  const printing = usePrinting();
  const reachesEnd = ledger !== undefined && before + ledger.items.length >= ledger.total;
  return (
    <ReportSheet
      label={text.generalLedgerTitle}
      footAtEnd
      foot={
        ledger !== undefined &&
        ledger.total > 0 && (
          <Pagination
            size="small"
            className={pagerClass}
            align="end"
            current={page}
            pageSize={generalLedgerPageSize}
            total={ledger.total}
            showSizeChanger={false}
            showTotal={(total) => text.total(total)}
            onChange={onPage}
          />
        )
      }
    >
      <GeneralLedgerTable
        ledger={ledger}
        loading={loading}
        before={before}
        closing={!printing ? 'foot' : reachesEnd ? 'row' : 'none'}
      />
    </ReportSheet>
  );
}
