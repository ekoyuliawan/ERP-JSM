import { getRouteApi } from '@tanstack/react-router';

import { AgingPrintPage } from '../components/AgingPrintPage';
import { ReceivablesAgingTable } from '../components/ReceivablesAgingTable';
import { RequirePermission } from '../components/RequirePermission';
import { useReceivablesAging } from '../hooks/useReports';
import { messages } from '../lib/messages';
import { receivablesAgingPermissions } from '../lib/permissions';
import { agingQuery } from '../lib/reportSearch';

const text = messages.receivablesAging;
const route = getRouteApi('/print/sales/receivables-aging');

export function ReceivablesAgingPrintPage() {
  return (
    <RequirePermission permission={receivablesAgingPermissions}>
      <ReceivablesAgingPrint />
    </RequirePermission>
  );
}

function ReceivablesAgingPrint() {
  const query = agingQuery(route.useSearch(), new Date());
  const report = useReceivablesAging(query);
  return (
    <AgingPrintPage
      title={text.title}
      asOf={query.as_of}
      currencyCode={report.data?.currency.code}
      report={report}
      table={(loading) => <ReceivablesAgingTable printed data={report.data} loading={loading} />}
    />
  );
}
