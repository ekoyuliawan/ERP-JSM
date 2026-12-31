import { getRouteApi } from '@tanstack/react-router';

import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintedReport } from '../components/PrintedReport';
import { RequirePermission } from '../components/RequirePermission';
import { UnreceivedWithholdingCertificatesTable } from '../components/UnreceivedWithholdingCertificatesTable';
import { useUnreceivedWithholdingCertificates } from '../hooks/useWithholdingCertificates';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatLongDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { reportAsOf } from '../lib/withholdingCertificateSearch';
import { printStanding } from '../lib/printStanding';

const text = messages.withholdingCertificates;
const route = getRouteApi('/print/sales/unreceived-withholding-certificates');

export function UnreceivedWithholdingCertificatesPrintPage() {
  return (
    <RequirePermission permission="withholding_certificate.read">
      <UnreceivedWithholdingCertificatesPrint />
    </RequirePermission>
  );
}

function UnreceivedWithholdingCertificatesPrint() {
  const asOf = reportAsOf(route.useSearch(), new Date());
  const report = useUnreceivedWithholdingCertificates(asOf);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  return (
    <PrintedReport
      title={text.reportTitle}
      period={messages.reports.printAsOf(formatLongDate(asOf))}
      currencyCode={report.data?.currency.code}
      orientation="landscape"
      cannotPrint={printStanding(report.data, report.error !== null)}
    >
      <LoadedContent message={text.reportLoadFailed} query={report}>
        {(loading) => (
          <UnreceivedWithholdingCertificatesTable data={report.data} loading={loading} printed />
        )}
      </LoadedContent>
    </PrintedReport>
  );
}
