import { getRouteApi } from '@tanstack/react-router';

import { AgingPrintPage } from '../components/AgingPrintPage';
import { PayablesAgingTable } from '../components/PayablesAgingTable';
import { RequirePermission } from '../components/RequirePermission';
import { usePayablesAging } from '../hooks/useReports';
import { messages } from '../lib/messages';
import { payablesAgingPermissions } from '../lib/permissions';
import { agingQuery } from '../lib/reportSearch';

const text = messages.payablesAging;
const route = getRouteApi('/print/purchasing/payables-aging');

export function PayablesAgingPrintPage() {
  return (
    <RequirePermission permission={payablesAgingPermissions}>
      <PayablesAgingPrint />
    </RequirePermission>
  );
}

function PayablesAgingPrint() {
  const query = agingQuery(route.useSearch(), new Date());
  const report = usePayablesAging(query);
  return (
    <AgingPrintPage
      title={text.title}
      asOf={query.as_of}
      currencyCode={report.data?.currency.code}
      report={report}
      table={(loading) => <PayablesAgingTable printed data={report.data} loading={loading} />}
    />
  );
}
