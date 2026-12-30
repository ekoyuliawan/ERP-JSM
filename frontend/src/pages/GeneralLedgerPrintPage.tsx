import { getRouteApi, Link } from '@tanstack/react-router';
import { Alert, Flex, theme } from 'antd';

import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { GeneralLedgerTable } from '../components/GeneralLedgerTable';
import { LoadedContent } from '../components/LoadedContent';
import { PrintedReport } from '../components/PrintedReport';
import { RequirePermission } from '../components/RequirePermission';
import { exportGeneralLedger } from '../hooks/useReportExports';
import { useWholeGeneralLedger } from '../hooks/useReports';
import type { GeneralLedgerFilter } from '../lib/reportSearch';
import { LedgerChangedError, PermissionDeniedError } from '../lib/api/errors';
import { formatLongRange } from '../lib/dates';
import { messages } from '../lib/messages';
import {
  generalLedgerFilter,
  generalLedgerPrintLimit,
  isRangeValid,
  reportRange,
  type GeneralLedgerPrintSearch,
} from '../lib/reportSearch';

const text = messages.reports;
const route = getRouteApi('/print/finance/general-ledger');

export function GeneralLedgerPrintPage() {
  return (
    <RequirePermission permission="journal_entry.read">
      <GeneralLedgerPrint />
    </RequirePermission>
  );
}

function GeneralLedgerPrint() {
  const search = route.useSearch();
  const range = reportRange(search, new Date());
  const rangeValid = isRangeValid(range);
  const chosen = search.account_id !== '';
  const filter = generalLedgerFilter(search, range);
  const ledger = useWholeGeneralLedger(filter, chosen && rangeValid);

  if (ledger.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const data = chosen && rangeValid ? ledger.data : undefined;
  const tooLong = data !== undefined && data.total > generalLedgerPrintLimit;
  // Nothing but the whole ledger goes to paper.
  const cannotPrint =
    !chosen || !rangeValid || ledger.isError || tooLong
      ? 'withheld'
      : data === undefined
        ? 'loading'
        : undefined;
  return (
    <PrintedReport
      title={text.generalLedgerTitle}
      account={data?.account}
      period={formatLongRange(range)}
      costCenter={data?.cost_center}
      currencyCode={data?.currency.code}
      orientation="landscape"
      cannotPrint={cannotPrint}
    >
      {!chosen ? (
        <Alert type="warning" showIcon title={text.chooseAccount} />
      ) : !rangeValid ? (
        <Alert type="warning" showIcon title={text.invalidRange} />
      ) : (
        <LoadedContent
          message={(failure) =>
            failure instanceof LedgerChangedError ? text.ledgerChanged : text.loadFailed
          }
          query={ledger}
        >
          {(loading) =>
            data !== undefined && tooLong ? (
              <TooLong total={data.total} filter={filter} search={search} />
            ) : (
              <GeneralLedgerTable printed closing="row" ledger={data} loading={loading} />
            )
          }
        </LoadedContent>
      )}
    </PrintedReport>
  );
}

interface TooLongProps {
  total: number;
  filter: GeneralLedgerFilter;
  search: GeneralLedgerPrintSearch;
}

/** What stands for a ledger past the print limit: its size, and the two ways round it. */
function TooLong({ total, filter, search }: TooLongProps) {
  const { token } = theme.useToken();
  return (
    <Flex vertical align="start" gap={token.marginSM}>
      <Alert
        type="warning"
        showIcon
        title={text.ledgerTooLong(total, generalLedgerPrintLimit)}
        description={text.ledgerTooLongHelp}
      />
      <Flex className="printed-report-controls" align="center" gap={token.marginMD}>
        <ExcelExportButton download={() => exportGeneralLedger(filter)} disabled={false} />
        <Link to="/finance/general-ledger" search={search}>
          {text.ledgerShortenPeriod}
        </Link>
      </Flex>
    </Flex>
  );
}
