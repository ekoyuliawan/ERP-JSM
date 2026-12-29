import { Typography } from 'antd';
import { useId } from 'react';

import { exportUnreceivedWithholdingCertificates } from '../hooks/useReportExports';
import { useUnreceivedWithholdingCertificates } from '../hooks/useWithholdingCertificates';
import { messages } from '../lib/messages';
import { DateFilter } from './DateFilter';
import { ExcelExportButton } from './ExcelExportButton';
import { FilterRow } from './FilterRow';
import { LoadedContent } from './LoadedContent';
import { PrintLink } from './PrintLink';
import { ReportSheet } from './ReportSheet';
import styles from './SheetWorkspace.module.css';
import { UnreceivedWithholdingCertificatesTable } from './UnreceivedWithholdingCertificatesTable';

const text = messages.withholdingCertificates;
const asOfId = 'withholding-report-as-of';

interface UnreceivedWithholdingCertificatesReportProps {
  /** The date the ages are counted to, as an ISO date. */
  asOf: string;
  onAsOf: (asOf: string) => void;
}

/**
 * Bukti Potong not yet handed over, per Pelanggan, with the age of the money they came with: the
 * second view of the page, with its own Excel and Cetak.
 */
export function UnreceivedWithholdingCertificatesReport({
  asOf,
  onAsOf,
}: UnreceivedWithholdingCertificatesReportProps) {
  const headingId = useId();
  const report = useUnreceivedWithholdingCertificates(asOf);
  return (
    <section aria-labelledby={headingId} className={styles.view}>
      <div className={styles.strip}>
        <h2 id={headingId} className={styles.stripTitle}>
          {text.reportTitle}
        </h2>
        <FilterRow flush>
          <DateFilter id={asOfId} label={text.reportAsOfLabel} value={asOf} onChange={onAsOf} />
        </FilterRow>
        <div className={styles.tools}>
          <ExcelExportButton
            download={() => exportUnreceivedWithholdingCertificates({ as_of: asOf })}
            disabled={report.data === undefined}
          />
          <PrintLink
            to="/print/sales/unreceived-withholding-certificates"
            search={{ as_of: asOf }}
            disabled={report.data === undefined}
          />
        </div>
        <Typography.Paragraph type="secondary" className={styles.help ?? ''}>
          {text.reportHelp}
        </Typography.Paragraph>
      </div>
      <LoadedContent fill message={text.reportLoadFailed} query={report}>
        {(loading) => (
          <ReportSheet label={text.reportTitle}>
            <UnreceivedWithholdingCertificatesTable data={report.data} loading={loading} />
          </ReportSheet>
        )}
      </LoadedContent>
    </section>
  );
}
