import { PrinterIcon } from '@phosphor-icons/react/dist/csr/Printer';
import { Button, ConfigProvider, Flex, Spin, theme } from 'antd';
import type { ReactNode } from 'react';

import { messages } from '../lib/messages';
import { contentTheme } from '../theme';

const text = messages.reports;

interface PrintedPageProps {
  orientation: 'portrait' | 'landscape';
  children: ReactNode;
}

/**
 * A page laid out for the browser's print dialog, which also saves it as a PDF: A4 pages
 * numbered in their margin, a Cetak button that is not printed, and nothing of the
 * application around it.
 */
export function PrintedPage({ orientation, children }: PrintedPageProps) {
  const { token } = theme.useToken();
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
    /* Nor is anything else there to be clicked, such as Coba lagi. */
    @media print { .printed-report button { display: none !important; } }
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
        {/* Not on paper, so it wears the application's look, whose text is readable. */}
        <ConfigProvider theme={contentTheme}>
          <Button
            type="primary"
            icon={<PrinterIcon aria-hidden />}
            onClick={() => {
              window.print();
            }}
          >
            {text.print}
          </Button>
        </ConfigProvider>
      </Flex>
      {/* Paper holds more of a page when its tables sit tight. */}
      <ConfigProvider componentSize="small" theme={{ token: { fontSize: token.fontSizeSM } }}>
        {children}
      </ConfigProvider>
    </div>
  );
}

/** What stands for a print that cannot be shown: its heading, then why. */
export function PrintedNotice({ title, children }: { title: string; children: ReactNode }) {
  const { token } = theme.useToken();
  return (
    <div style={{ padding: token.paddingLG }}>
      <h1 style={{ fontSize: token.fontSizeHeading4, marginTop: 0 }}>{title}</h1>
      {children}
    </div>
  );
}

/** What stands for a print still being loaded: its heading over the spinner. */
export function PrintedLoading({ title }: { title: string }) {
  return (
    <PrintedNotice title={title}>
      <Flex justify="center">
        <Spin />
      </Flex>
    </PrintedNotice>
  );
}
