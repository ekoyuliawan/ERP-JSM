import { Flex, theme, Typography } from 'antd';
import { useId } from 'react';

import { useOpenAt } from '../hooks/useOpenAt';
import { exportUnreceivedWithholdingCertificates } from '../hooks/useReportExports';
import { useUnreceivedWithholdingCertificates } from '../hooks/useWithholdingCertificates';
import { messages } from '../lib/messages';
import { unreceivedReportAnchor } from '../lib/withholdingCertificateSearch';
import { DateFilter } from './DateFilter';
import { ExcelExportButton } from './ExcelExportButton';
import { FilterRow } from './FilterRow';
import { LoadedContent } from './LoadedContent';
import { PrintLink } from './PrintLink';
import { UnreceivedWithholdingCertificatesTable } from './UnreceivedWithholdingCertificatesTable';

const text = messages.withholdingCertificates;
const asOfId = 'withholding-report-as-of';

interface UnreceivedWithholdingCertificatesReportProps {
  /** The date the ages are counted to, as an ISO date. */
  asOf: string;
  onAsOf: (asOf: string) => void;
  /** Whether what stands above the report on its page has loaded. */
  aboveLoaded: boolean;
}

/**
 * Bukti Potong not yet handed over, per Pelanggan, with the age of the money they came with: the
 * second part of the page's sheet, under a rule, with its own Excel and Cetak.
 */
export function UnreceivedWithholdingCertificatesReport({
  asOf,
  onAsOf,
  aboveLoaded,
}: UnreceivedWithholdingCertificatesReportProps) {
  const { token } = theme.useToken();
  const headingId = useId();
  const report = useUnreceivedWithholdingCertificates(asOf);
  const open = useOpenAt(unreceivedReportAnchor, aboveLoaded && report.data !== undefined);
  return (
    <section
      ref={open}
      id={unreceivedReportAnchor}
      aria-labelledby={headingId}
      style={{
        marginTop: token.marginXL,
        paddingTop: token.paddingLG,
        borderTop: `${String(token.lineWidth)}px solid ${token.colorBorderSecondary}`,
      }}
    >
      <Flex wrap justify="space-between" align="center" gap="middle">
        <h2 id={headingId} style={{ fontSize: token.fontSizeHeading5, margin: 0 }}>
          {text.reportTitle}
        </h2>
        <Flex wrap gap="small">
          <ExcelExportButton
            download={() => exportUnreceivedWithholdingCertificates({ as_of: asOf })}
            disabled={report.data === undefined}
          />
          <PrintLink
            to="/print/sales/unreceived-withholding-certificates"
            search={{ as_of: asOf }}
            disabled={report.data === undefined}
          />
        </Flex>
      </Flex>
      <Typography.Paragraph type="secondary">{text.reportHelp}</Typography.Paragraph>
      <FilterRow>
        <DateFilter id={asOfId} label={text.reportAsOfLabel} value={asOf} onChange={onAsOf} />
      </FilterRow>
      <LoadedContent message={text.reportLoadFailed} query={report}>
        {(loading) => (
          <UnreceivedWithholdingCertificatesTable data={report.data} loading={loading} />
        )}
      </LoadedContent>
    </section>
  );
}
