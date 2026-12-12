import { PrinterOutlined } from '@ant-design/icons';
import { Button, ConfigProvider, Flex, theme } from 'antd';
import { type ReactNode, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import type { CostCenterRef } from '../lib/api/client';
import { formatPrintedAt } from '../lib/dates';
import { messages } from '../lib/messages';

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

/**
 * A report laid out for the browser's print dialog, which also saves it as a PDF: A4 pages
 * numbered in their margin, headed by the kop the Excel export carries, and nothing of the
 * application around it.
 */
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
  // The moment the view opened, so the kop does not change while the User prints.
  const [printedAt] = useState(() => new Date());
  if (me.data === undefined) {
    return null;
  }
  const page = `
    @page {
      size: A4 ${orientation};
      margin: 15mm 12mm 18mm;
      @bottom-right {
        content: ${text.printPageNumber};
        font-family: ${token.fontFamily};
        font-size: 9pt;
      }
    }
    @media print { .printed-report-controls { display: none !important; } }
    @media print {
      /* A row stays whole on one page, and the Total closes the table once, not every page. */
      .printed-report tr { break-inside: avoid; }
      .printed-report tfoot { display: table-row-group; }
    }
  `;
  return (
    <div
      className="printed-report"
      style={{
        maxWidth: orientation === 'portrait' ? '210mm' : '297mm',
        margin: '0 auto',
        padding: token.paddingLG,
        background: token.colorBgContainer,
      }}
    >
      <style>{page}</style>
      <Flex
        className="printed-report-controls"
        justify="end"
        style={{ marginBottom: token.marginMD }}
      >
        <Button
          type="primary"
          icon={<PrinterOutlined aria-hidden />}
          onClick={() => {
            window.print();
          }}
        >
          {text.print}
        </Button>
      </Flex>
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
      {/* Paper holds more of a report when its tables sit tight. */}
      <ConfigProvider componentSize="small" theme={{ token: { fontSize: token.fontSizeSM } }}>
        {children}
      </ConfigProvider>
    </div>
  );
}
