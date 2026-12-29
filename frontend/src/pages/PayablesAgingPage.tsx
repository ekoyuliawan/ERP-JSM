import { getRouteApi } from '@tanstack/react-router';

import { AgingReportPage } from '../components/AgingReportPage';
import { PrintLink } from '../components/PrintLink';
import { PayablesAgingTable } from '../components/PayablesAgingTable';
import { RequirePermission } from '../components/RequirePermission';
import { exportPayablesAging } from '../hooks/useReportExports';
import { usePayablesAging } from '../hooks/useReports';
import { messages } from '../lib/messages';
import { payablesAgingPermissions } from '../lib/permissions';
import { agingQuery } from '../lib/reportSearch';

const text = messages.payablesAging;
const route = getRouteApi('/shell/purchasing/payables-aging');

export function PayablesAgingPage() {
  return (
    <RequirePermission permission={payablesAgingPermissions}>
      <PayablesAgingContent />
    </RequirePermission>
  );
}

function PayablesAgingContent() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = agingQuery(search, new Date());
  const report = usePayablesAging(query);
  return (
    <AgingReportPage
      title={text.title}
      note={text.note}
      filterId="payables-aging-as-of"
      asOf={query.as_of}
      report={report}
      currency={report.data?.currency.code}
      onAsOfChange={(date) => {
        void navigate({ search: (prev) => ({ ...prev, as_of: date }) });
      }}
      download={() => exportPayablesAging(query)}
      printLink={
        <PrintLink
          to="/print/purchasing/payables-aging"
          search={search}
          disabled={report.data === undefined}
        />
      }
      table={(loading) => <PayablesAgingTable data={report.data} loading={loading} />}
    />
  );
}
