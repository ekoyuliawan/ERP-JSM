import { PrinterIcon } from '@phosphor-icons/react/dist/csr/Printer';
import { Button, ConfigProvider, Flex, Spin, theme } from 'antd';
import { type ReactNode, useContext, useId, useState } from 'react';

import { useContentTheme } from '../hooks/useContentTheme';
import type { Me } from '../lib/api/client';
import { messages } from '../lib/messages';
import { PrintBatchContext } from '../lib/printBatch';
import { CompanyLetterhead } from './CompanyLetterhead';
import { nameClass } from './pageTable';

const text = messages.reports;

export interface PrintedPageProps {
  orientation: 'portrait' | 'landscape';
  /** Heads a document with the company's kop; Cetak then waits for its logo. */
  company?: Me['company'];
  /** What Cetak waits for is still loading, or must not go to paper at all. */
  cannotPrint?: 'loading' | 'withheld' | undefined;
  /** Sets the rows close, for a table that runs to many sheets. */
  dense?: boolean | undefined;
  /** Said at the top of every sheet after the first, which has lost the kop: what the sheets are of. */
  running: string;
  children: ReactNode;
}

/** The margin a browser gives the body, which paper keeps (theme.css drops it on screen only). */
const bodyMargin = 8;

/** `words` as a CSS string, whatever they hold. */
const cssString = (words: string) =>
  `"${words.replace(/["\\\n\r\f]/g, (char) => `\\${char.charCodeAt(0).toString(16)} `)}"`;

/**
 * The rules of `@page` that say `words` at the top of every sheet after the first, which has lost
 * the title: what the sheets are of.
 */
function runningRules(words: string, fontFamily: string, inset: string) {
  return {
    margin: `@top-left { content: ${cssString(words)}; font-family: ${fontFamily}; font-size: 9pt; padding-inline-start: ${inset}; }`,
    first: '@page :first { @top-left { content: none; } }',
  };
}

/** The same for a page of the application printed as it stands, such as a Role's. */
export function RunningHead({ words }: { words: string }) {
  const { token } = theme.useToken();
  // In line with what is on the sheet under it, which keeps the page's own padding.
  const inset = `${String(token.paddingLG)}px`;
  const { margin, first } = runningRules(words, token.fontFamily, inset);
  // Room for the words, which a sheet printed with no margin of its own has none of.
  return <style>{`@page { margin: 15mm 12mm; ${margin} } ${first}`}</style>;
}

/** A document sets its lines close, so that an ordinary one and its signatures fit one sheet. */
const closeLines = '.printed-report, .printed-report .ant-table { line-height: 1.35; }';

/** Nothing on paper is there to be clicked, such as Coba lagi. */
const noButtonsOnPaper = (root: string) =>
  `@media print { .${root} button { display: none !important; } }`;

/**
 * A page laid out for the browser's print dialog, which also saves it as a PDF: A4 pages
 * numbered in their margin, a Cetak button that is not printed, and nothing of the
 * application around it.
 */
export function PrintedPage({
  orientation,
  company,
  cannotPrint,
  dense = false,
  running,
  children,
}: PrintedPageProps) {
  const { token } = theme.useToken();
  const close = dense || company !== undefined;
  const contentTheme = useContentTheme();
  // The logo version that has finished loading, or failed to: printing sooner would miss it.
  const [settledLogo, setSettledLogo] = useState<string>();
  const awaitsLogo = company?.logo_version !== undefined && settledLogo !== company.logo_version;
  // Among several documents each names its own sheets, so each keeps its orientation and its words
  // at the head of them, and none is numbered: a browser counts the pages of the whole print, not
  // of one document.
  const batch = useContext(PrintBatchContext);
  const sheet = `${orientation}Sheet${useId().replaceAll(/[^a-zA-Z0-9]/g, '')}`;
  // The page's margin is most of what paper needs at its sides: the sheet adds less of its own
  // there than on screen, so that a table has the room for its words. What the margin says lines
  // up with it.
  const paperSide = token.paddingXS;
  const inset = `${String(paperSide + bodyMargin)}px`;
  const numbered = `@bottom-right {
        content: ${text.printPageNumber};
        padding-inline-end: ${inset};
        font-family: ${token.fontFamily};
        font-size: 9pt;
      }`;
  const head = runningRules(running, token.fontFamily, inset);
  const page = `
    /* Paper does not scroll, and a browser shrinks a page only so far before it cuts the columns
       at the right. So text turns to the next line wherever it must; figures, dates and numbers
       stay whole. */
    .printed-report { overflow-wrap: break-word; }
    .printed-report dd { overflow-wrap: anywhere; }
    .printed-report .${nameClass} { min-width: 12ch; overflow-wrap: anywhere; }
    @page ${batch === undefined ? '' : sheet} {
      size: A4 ${orientation};
      margin: 15mm 12mm 18mm;
      ${batch === undefined ? numbered : ''}
      ${head.margin}
    }
    ${batch === undefined ? head.first : `.${sheet} { page: ${sheet}; }`}
    @media print { .printed-report-controls { display: none !important; } }
    ${noButtonsOnPaper('printed-report')}
    ${close ? closeLines : ''}
    @media print {
      /* A row stays whole on one page, and the Total closes the table once, not every page. */
      .printed-report tr { break-inside: avoid; }
      /* What heads the rows under it, such as a Pelanggan, is not left alone at a sheet's foot. */
      .printed-report tr:has(> td[colspan]:first-child) { break-after: avoid; }
      .printed-report tfoot { display: table-row-group; }
      /* The paper has its own margin: padding under the last line would take one more sheet. */
      .printed-report { padding: 0 ${String(paperSide)}px !important; }
      /* A heading, with the note or warning under it, is never left alone at the foot of a page.
         Ant Design puts an empty box above a table, where a browser would still break. */
      .printed-report h2,
      .printed-report h2 + .ant-alert,
      .printed-report h2 + .ant-typography { break-after: avoid; }
      .printed-report .ant-table-wrapper::before { display: none; }
      /* A table with no rules down its sides stands as wide as the text over and under it. */
      .printed-report .ant-table:not(.ant-table-bordered) tr > :first-child {
        padding-inline-start: 0 !important;
      }
      .printed-report .ant-table:not(.ant-table-bordered) tr > :last-child {
        padding-inline-end: 0 !important;
      }
      /* A table's left rule belongs to its cells: drawn by the box around them, it runs on to the
         foot of every sheet the table breaks over. */
      .printed-report .ant-table-bordered > .ant-table-container { border-inline-start: 0 !important; }
      .printed-report .ant-table-bordered tr > :first-child {
        border-inline-start: ${String(token.lineWidth)}px ${token.lineType} ${token.colorBorderSecondary};
      }
    }
  `;
  return (
    <div
      className={`printed-report printed-${orientation} ${sheet}`}
      style={{
        maxWidth: orientation === 'portrait' ? '210mm' : '297mm',
        margin: '0 auto',
        padding: token.paddingLG,
        background: token.colorBgContainer,
      }}
    >
      <style>{page}</style>
      {batch === undefined && (
        <Flex
          className="printed-report-controls"
          justify="end"
          style={{ marginBottom: token.marginMD }}
        >
          {/* Not on paper, so it wears the application's look, whose text is readable. */}
          <ConfigProvider theme={contentTheme}>
            <Button
              type="primary"
              loading={awaitsLogo || cannotPrint === 'loading'}
              disabled={cannotPrint === 'withheld'}
              icon={<PrinterIcon aria-hidden />}
              onClick={() => {
                window.print();
              }}
            >
              {text.print}
            </Button>
          </ConfigProvider>
        </Flex>
      )}
      {/* Paper holds more of a page when its tables sit tight. */}
      <ConfigProvider
        componentSize="small"
        theme={{
          // What a table with no rows says is read on paper, not greyed out as on a screen.
          token: { fontSize: token.fontSizeSM, colorTextDisabled: token.colorTextSecondary },
          ...(close && {
            components: { Table: { cellPaddingBlockSM: token.paddingXXS } },
          }),
        }}
      >
        {company !== undefined && (
          <CompanyLetterhead
            company={company}
            onLogoSettled={(version) => {
              setSettledLogo(version);
              batch?.settle(version);
            }}
          />
        )}
        {children}
      </ConfigProvider>
    </div>
  );
}

/** A name or free text in a printed table, which leaves the figures beside it their room. */
export function PrintedName({ children }: { children: ReactNode }) {
  return <div className={nameClass}>{children}</div>;
}

/** What stands for a print that cannot be shown: its heading, then why. */
export function PrintedNotice({ title, children }: { title: string; children: ReactNode }) {
  const { token } = theme.useToken();
  return (
    <div className="printed-notice" style={{ padding: token.paddingLG }}>
      <style>{noButtonsOnPaper('printed-notice')}</style>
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
