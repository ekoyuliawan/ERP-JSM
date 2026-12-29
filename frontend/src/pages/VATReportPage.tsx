import { getRouteApi } from '@tanstack/react-router';
import { Form } from 'antd';

import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { PrintLink } from '../components/PrintLink';
import { ReportPage } from '../components/ReportPage';
import { ReportSheet } from '../components/ReportSheet';
import { RequirePermission } from '../components/RequirePermission';
import { SelectInput } from '../components/SelectInput';
import { VATReportView, VATResult } from '../components/VATReportView';
import { exportVATReport } from '../hooks/useReportExports';
import { useVATReport } from '../hooks/useReports';
import { PermissionDeniedError } from '../lib/api/errors';
import { masaOptions } from '../lib/dates';
import { monthYear } from '../lib/months';
import { messages } from '../lib/messages';
import { vatQuery } from '../lib/reportSearch';

const text = messages.vatReport;
const route = getRouteApi('/shell/finance/vat-report');

export function VATReportPage() {
  return (
    <RequirePermission permission="financial_report.read">
      <VATReportContent />
    </RequirePermission>
  );
}

function VATReportContent() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = vatQuery(search, new Date());
  const report = useVATReport(query);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const data = report.data;
  const period = text.printPeriod(monthYear(`${query.period}-01`));
  return (
    <ReportPage
      title={text.title}
      subtitle={data === undefined ? period : messages.reports.subtitle(period, data.currency.code)}
      note={text.note}
      actions={
        <>
          <ExcelExportButton
            download={() => exportVATReport(query)}
            disabled={data === undefined}
          />
          <PrintLink to="/print/finance/vat-report" search={query} disabled={data === undefined} />
        </>
      }
      filters={
        <Form.Item label={text.periodLabel} htmlFor="vat-period">
          <SelectInput
            id="vat-period"
            value={query.period}
            options={masaOptions(new Date(), query.period)}
            showSearch={false}
            popupMatchSelectWidth={false}
            onChange={(period) => {
              void navigate({ search: (prev) => ({ ...prev, period }) });
            }}
          />
        </Form.Item>
      }
    >
      <LoadedContent fill message={messages.reports.loadFailed} query={report}>
        {(loading) => (
          <ReportSheet label={text.title} foot={data && <VATResult data={data} />}>
            <VATReportView data={data} loading={loading} />
          </ReportSheet>
        )}
      </LoadedContent>
    </ReportPage>
  );
}
