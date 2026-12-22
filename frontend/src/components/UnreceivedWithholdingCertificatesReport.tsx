import { Alert, Card, Flex, Form, Input, theme } from 'antd';

import { exportUnreceivedWithholdingCertificates } from '../hooks/useReportExports';
import { useUnreceivedWithholdingCertificates } from '../hooks/useWithholdingCertificates';
import { messages } from '../lib/messages';
import { ExcelExportButton } from './ExcelExportButton';
import { PrintLink } from './PrintLink';
import { UnreceivedWithholdingCertificatesTable } from './UnreceivedWithholdingCertificatesTable';

const text = messages.withholdingCertificates;
const asOfId = 'withholding-report-as-of';

interface UnreceivedWithholdingCertificatesReportProps {
  /** The date the ages are counted to, as an ISO date. */
  asOf: string;
  onAsOf: (asOf: string) => void;
}

/** Bukti Potong not yet handed over, per Pelanggan, with the age of the money they came with. */
export function UnreceivedWithholdingCertificatesReport({
  asOf,
  onAsOf,
}: UnreceivedWithholdingCertificatesReportProps) {
  const { token } = theme.useToken();
  const report = useUnreceivedWithholdingCertificates(asOf);
  return (
    <Card
      title={<h2 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.reportTitle}</h2>}
      extra={
        <Flex align="center" gap="small">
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
      }
    >
      <Flex vertical gap={token.marginSM}>
        <Form layout="inline">
          <Form.Item label={text.reportAsOfLabel} htmlFor={asOfId}>
            <Input
              id={asOfId}
              type="date"
              value={asOf}
              onChange={(event) => {
                onAsOf(event.target.value);
              }}
            />
          </Form.Item>
        </Form>
        <p style={{ color: token.colorTextSecondary, margin: 0 }}>{text.reportHelp}</p>
        {report.isError && <Alert type="error" showIcon title={text.reportLoadFailed} />}
        <UnreceivedWithholdingCertificatesTable data={report.data} loading={report.isFetching} />
      </Flex>
    </Card>
  );
}
