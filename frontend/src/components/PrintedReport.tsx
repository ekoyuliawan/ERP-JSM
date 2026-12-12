import { PrinterOutlined } from '@ant-design/icons';
import { Button, Flex, theme } from 'antd';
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
      @bottom-right { content: "Halaman " counter(page) " dari " counter(pages); font-size: 9pt; }
    }
    @media print { .printed-report-controls { display: none !important; } }
  `;
  return (
    <div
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
        <div>NPWP {me.data.company.npwp}</div>
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: `${String(token.marginSM)}px 0 0` }}>
          {title}
        </h1>
        <div>{period}</div>
        {costCenter != null && (
          <div>
            Pusat Biaya {costCenter.code} {costCenter.name}
          </div>
        )}
        <div>
          Dicetak {formatPrintedAt(printedAt)} oleh {me.data.email}
        </div>
      </header>
      {children}
    </div>
  );
}
