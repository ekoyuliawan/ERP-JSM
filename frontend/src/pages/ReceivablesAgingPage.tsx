import { getRouteApi } from '@tanstack/react-router';
import { Alert, Card, Flex, Form, theme } from 'antd';

import { DateFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { PrintLink } from '../components/PrintLink';
import { ReceivablesAgingTable } from '../components/ReceivablesAgingTable';
import { RequirePermission } from '../components/RequirePermission';
import { exportReceivablesAging } from '../hooks/useReportExports';
import { useReceivablesAging } from '../hooks/useReports';
import { PermissionDeniedError, ServerValidationError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { receivablesAgingPermissions } from '../lib/permissions';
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
  const { token } = theme.useToken();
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
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>}
      extra={
        <Flex align="center" gap="small">
          <ExcelExportButton
            download={() => exportReceivablesAging(query)}
            disabled={report.data === undefined}
          />
          <PrintLink
            to="/print/sales/receivables-aging"
            search={search}
            disabled={report.data === undefined}
          />
        </Flex>
      }
    >
      <Form layout="inline" style={{ marginBottom: token.marginMD }}>
        <DateFilter
          id="receivables-aging-as-of"
          label={messages.reports.asOfLabel}
          value={query.as_of}
          {...(asOfError === undefined ? {} : { error: asOfError })}
          onChange={(date) => {
            refine({ as_of: date });
          }}
        />
      </Form>
      <Alert type="info" showIcon style={{ marginBottom: token.marginMD }} title={text.note} />
      {report.isError && asOfError === undefined && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={messages.reports.loadFailed}
        />
      )}
      <ReceivablesAgingTable data={report.data} loading={report.isFetching} />
    </Card>
  );
}
