import { getRouteApi } from '@tanstack/react-router';

import { AgingReportPage } from '../components/AgingReportPage';
import { PrintLink } from '../components/PrintLink';
import { ReceivablesAgingTable } from '../components/ReceivablesAgingTable';
import { RequirePermission } from '../components/RequirePermission';
import { exportReceivablesAging } from '../hooks/useReportExports';
import { useReceivablesAging } from '../hooks/useReports';
import { messages } from '../lib/messages';
import { receivablesAgingPermissions } from '../lib/permissions';
import { agingQuery } from '../lib/reportSearch';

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
  const query = agingQuery(search, new Date());
  const report = useReceivablesAging(query);
  return (
    <AgingReportPage
      title={text.title}
      note={text.note}
      filterId="receivables-aging-as-of"
      asOf={query.as_of}
      report={report}
      currency={report.data?.currency.code}
      onAsOfChange={(date) => {
        void navigate({ search: (prev) => ({ ...prev, as_of: date }) });
      }}
      download={() => exportReceivablesAging(query)}
      printLink={
        <PrintLink
          to="/print/sales/receivables-aging"
          search={search}
          disabled={report.data === undefined}
        />
      }
      table={(loading) => <ReceivablesAgingTable data={report.data} loading={loading} />}
    />
  );
}
