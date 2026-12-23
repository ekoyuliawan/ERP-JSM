import { theme } from 'antd';
import { type ReactNode, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import { usePageSubject } from '../hooks/usePageSubject';
import type { CostCenterRef } from '../lib/api/client';
import { formatPrintedAt } from '../lib/dates';
import { messages } from '../lib/messages';
import { PrintedPage } from './PrintedPage';

const text = messages.reports;

interface PrintedReportProps {
  title: string;
  /** The range or the date the report covers, in words. */
  period: string;
  costCenter?: CostCenterRef | null | undefined;
  /** The report's currency, once the report has loaded. */
  currencyCode: string | undefined;
  orientation: 'portrait' | 'landscape';
  children: ReactNode;
}

/** A printed report, headed by the kop the Excel export carries. */
export function PrintedReport({
  title,
  period,
  costCenter,
  currencyCode,
  orientation,
  children,
}: PrintedReportProps) {
  const { token } = theme.useToken();
  const me = useMe();
  usePageSubject(title);
  // The moment the view opened, so the kop does not change while the User prints.
  const [printedAt] = useState(() => new Date());
  if (me.data === undefined) {
    return null;
  }
  return (
    <PrintedPage orientation={orientation}>
      <header style={{ marginBottom: token.marginLG }}>
        <div style={{ fontSize: token.fontSizeLG, fontWeight: token.fontWeightStrong }}>
          {me.data.company.legal_name}
        </div>
        <div>{text.printNpwp(me.data.company.npwp)}</div>
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: `${String(token.marginSM)}px 0 0` }}>
          {title}
        </h1>
        <div>{period}</div>
        {currencyCode !== undefined && <div>{text.printCurrency(currencyCode)}</div>}
        {costCenter != null && <div>{text.printCostCenter(costCenter.code, costCenter.name)}</div>}
        <div>{text.printedBy(formatPrintedAt(printedAt), me.data.email)}</div>
      </header>
      {children}
    </PrintedPage>
  );
}
