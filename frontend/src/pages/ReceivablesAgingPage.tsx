import { getRouteApi } from '@tanstack/react-router';

import { DateFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintLink } from '../components/PrintLink';
import { ReportPage } from '../components/ReportPage';
import { ReceivablesAgingTable } from '../components/ReceivablesAgingTable';
import { RequirePermission } from '../components/RequirePermission';
import { exportReceivablesAging } from '../hooks/useReportExports';
import { useReceivablesAging } from '../hooks/useReports';
import { PermissionDeniedError, ServerValidationError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { receivablesAgingPermissions } from '../lib/permissions';
import { hasOwnData } from '../lib/queryState';
import { type ReceivablesAgingSearch, receivablesAgingQuery } from '../lib/reportSearch';

const text = messages.receivablesAging;
const route = getRouteApi('/shell/sales/receivables-aging');

export function ReceivablesAgingPage() {
  return (
    <RequirePermission permission={receivablesAgingPermissions}>
      <ReceivablesAgingContent />
    </RequirePermission>
  );
}

function ReceivablesAgingContent() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = receivablesAgingQuery(search, new Date());
  const report = useReceivablesAging(query);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const refine = (change: Partial<ReceivablesAgingSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const asOfError =
    report.error instanceof ServerValidationError
      ? report.error.fields.find((f) => f.field === 'as_of')?.message
      : undefined;

  return (
    <ReportPage
      title={text.title}
      actions={
        <>
          <ExcelExportButton
            download={() => exportReceivablesAging(query)}
            disabled={report.data === undefined}
          />
          <PrintLink
            to="/print/sales/receivables-aging"
            search={search}
            disabled={report.data === undefined}
          />
        </>
      }
      filters={
        <DateFilter
          id="receivables-aging-as-of"
          label={messages.reports.asOfLabel}
          value={query.as_of}
          {...(asOfError === undefined ? {} : { error: asOfError })}
          onChange={(date) => {
            refine({ as_of: date });
          }}
        />
      }
      note={text.note}
    >
      {/* A refused date is said on its field, and leaves nothing to show. */}
      {asOfError === undefined && (
        <LoadedContent message={messages.reports.loadFailed} query={report}>
          <ReceivablesAgingTable
            data={report.data}
            loading={report.isFetching || !hasOwnData(report)}
          />
        </LoadedContent>
      )}
    </ReportPage>
  );
}
