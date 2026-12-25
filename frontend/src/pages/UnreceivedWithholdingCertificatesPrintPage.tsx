import { getRouteApi } from '@tanstack/react-router';
import { Alert } from 'antd';

import { Forbidden } from '../components/Forbidden';
import { PrintedReport } from '../components/PrintedReport';
import { RequirePermission } from '../components/RequirePermission';
import { UnreceivedWithholdingCertificatesTable } from '../components/UnreceivedWithholdingCertificatesTable';
import { useUnreceivedWithholdingCertificates } from '../hooks/useWithholdingCertificates';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatLongDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { reportAsOf } from '../lib/withholdingCertificateSearch';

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
    >
      {report.isError && <Alert type="error" showIcon title={text.reportLoadFailed} />}
      {/* A table with nothing loaded would claim there is nothing to show. */}
      {(report.data !== undefined || !report.isError) && (
        <UnreceivedWithholdingCertificatesTable
          data={report.data}
          loading={report.isFetching}
          printed
        />
      )}
    </PrintedReport>
  );
}
