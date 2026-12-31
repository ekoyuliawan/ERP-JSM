import { getRouteApi } from '@tanstack/react-router';
import { Typography } from 'antd';

import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintedReport } from '../components/PrintedReport';
import { RequirePermission } from '../components/RequirePermission';
import { VATReportView } from '../components/VATReportView';
import { useVATReport } from '../hooks/useReports';
import { PermissionDeniedError } from '../lib/api/errors';
import { monthYear } from '../lib/months';
import { messages } from '../lib/messages';
import { vatQuery } from '../lib/reportSearch';
import { printStanding } from '../lib/printStanding';

const text = messages.vatReport;
const route = getRouteApi('/print/finance/vat-report');

export function VATReportPrintPage() {
  return (
    <RequirePermission permission="financial_report.read">
      <VATReportPrint />
    </RequirePermission>
  );
}

function VATReportPrint() {
  const search = route.useSearch();
  const query = vatQuery(search, new Date());
  const report = useVATReport(query);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const data = report.data;
  return (
    <PrintedReport
      title={text.title}
      period={text.printPeriod(monthYear(`${query.period}-01`))}
      currencyCode={data?.currency.code}
      orientation="landscape"
      cannotPrint={printStanding(data, report.error !== null)}
    >
      <Typography.Paragraph>{text.note}</Typography.Paragraph>
      <LoadedContent message={messages.reports.loadFailed} query={report}>
        {(loading) => <VATReportView data={data} loading={loading} printed />}
      </LoadedContent>
    </PrintedReport>
  );
}
