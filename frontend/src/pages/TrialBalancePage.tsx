import { getRouteApi } from '@tanstack/react-router';
import { Alert, Card, Flex, Form, Tag, theme } from 'antd';

import { ReportRangeFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { PrintLink } from '../components/PrintLink';
import { RequirePermission } from '../components/RequirePermission';
import { isBalanced, TrialBalanceTable } from '../components/TrialBalanceTable';
import { useTrialBalance } from '../hooks/useReports';
import { exportTrialBalance } from '../hooks/useReportExports';
import { PermissionDeniedError } from '../lib/api/errors';
import { messages } from '../lib/messages';
import { type TrialBalanceSearch, isRangeValid, reportRange } from '../lib/reportSearch';

const text = messages.reports;
const route = getRouteApi('/shell/finance/trial-balance');

export function TrialBalancePage() {
  return (
    <RequirePermission permission="journal_entry.read">
      <TrialBalanceContent />
    </RequirePermission>
  );
}

function TrialBalanceContent() {
  const { token } = theme.useToken();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const range = reportRange(search, new Date());
  const rangeValid = isRangeValid(range);
  const report = useTrialBalance(range, rangeValid);

  if (report.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }

  const setRange = (change: Partial<TrialBalanceSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change }) });
  };
  const data = rangeValid ? report.data : undefined;

  return (
    <Card
      title={
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.trialBalanceTitle}</h1>
      }
      extra={
        <Flex align="center" gap="small">
          {data !== undefined &&
            (isBalanced(data.totals) ? (
              <Tag color="success">{text.balanced}</Tag>
            ) : (
              <Tag color="error">{text.unbalanced}</Tag>
            ))}
          <ExcelExportButton download={() => exportTrialBalance(range)} disabled={!rangeValid} />
          <PrintLink to="/print/finance/trial-balance" search={search} disabled={!rangeValid} />
        </Flex>
      }
    >
      <Form layout="inline" style={{ marginBottom: token.marginMD }}>
        <ReportRangeFilter idPrefix="trial-balance" range={range} onChange={setRange} />
      </Form>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: token.marginMD }}
        title={text.cumulativeNote}
      />
      {!rangeValid && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.invalidRange}
        />
      )}
      {report.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.loadFailed}
        />
      )}
      <TrialBalanceTable data={data} loading={report.isFetching} />
    </Card>
  );
}
