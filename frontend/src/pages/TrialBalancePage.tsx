import { getRouteApi } from '@tanstack/react-router';
import { PrinterOutlined } from '@ant-design/icons';
import { Alert, Card, Flex, Form, Input, Tag, theme } from 'antd';

import { ExcelExportButton } from '../components/ExcelExportButton';
import { ButtonLink } from '../components/ButtonLink';
import { Forbidden } from '../components/Forbidden';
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

  const setDate = (bound: keyof TrialBalanceSearch, value: string) => {
    void navigate({ search: (prev) => ({ ...prev, [bound]: value }) });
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
          <ButtonLink
            to="/print/finance/trial-balance"
            search={search}
            target="_blank"
            icon={<PrinterOutlined aria-hidden />}
            disabled={!rangeValid}
          >
            {text.print}
          </ButtonLink>
        </Flex>
      }
    >
      <Form layout="inline" style={{ marginBottom: token.marginMD }}>
        <Form.Item label={text.dateFromLabel} htmlFor="trial-balance-date-from">
          <Input
            id="trial-balance-date-from"
            type="date"
            value={range.date_from}
            onChange={(event) => {
              setDate('date_from', event.target.value);
            }}
          />
        </Form.Item>
        <Form.Item label={text.dateToLabel} htmlFor="trial-balance-date-to">
          <Input
            id="trial-balance-date-to"
            type="date"
            value={range.date_to}
            onChange={(event) => {
              setDate('date_to', event.target.value);
            }}
          />
        </Form.Item>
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
