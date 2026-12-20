import { Alert, Card, Flex, Form, Input, Table, theme, type TableColumnsType } from 'antd';

import { useUnreceivedWithholdingCertificates } from '../hooks/useWithholdingCertificates';
import type {
  UnreceivedWithholdingCertificateAging,
  UnreceivedWithholdingCertificates,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';

const text = messages.withholdingCertificates;
const { refLabel } = messages.documentForm;
const asOfId = 'withholding-report-as-of';

type Row = UnreceivedWithholdingCertificates['rows'][number];

const buckets = ['age_0_30', 'age_31_60', 'age_61_90', 'age_over_90'] as const;

function columns(minorUnit: number): TableColumnsType<Row> {
  const amount = (value: string) => formatAmount(value, minorUnit);
  return [
    {
      title: text.reportCustomer,
      key: 'customer',
      render: (_, { customer }) => refLabel(customer.code, customer.name),
    },
    {
      title: text.reportCount,
      key: 'count',
      align: 'right',
      render: (_, { aging }) => aging.count,
    },
    ...buckets.map((bucket) => ({
      title: text.reportBuckets[bucket],
      key: bucket,
      align: 'right' as const,
      render: (_: unknown, { aging }: Row) => amount(aging[bucket]),
    })),
    {
      title: text.reportTotal,
      key: 'total',
      align: 'right',
      render: (_, { aging }) => <strong>{amount(aging.total)}</strong>,
    },
  ];
}

function TotalsRow({
  totals,
  minorUnit,
}: {
  totals: UnreceivedWithholdingCertificateAging;
  minorUnit: number;
}) {
  const amount = (value: string) => formatAmount(value, minorUnit);
  return (
    <Table.Summary.Row>
      <Table.Summary.Cell index={0}>
        <strong>{text.reportTotals}</strong>
      </Table.Summary.Cell>
      <Table.Summary.Cell index={1} align="right">
        <strong>{totals.count}</strong>
      </Table.Summary.Cell>
      {buckets.map((bucket, index) => (
        <Table.Summary.Cell key={bucket} index={index + 2} align="right">
          <strong>{amount(totals[bucket])}</strong>
        </Table.Summary.Cell>
      ))}
      <Table.Summary.Cell index={buckets.length + 2} align="right">
        <strong>{amount(totals.total)}</strong>
      </Table.Summary.Cell>
    </Table.Summary.Row>
  );
}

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
  const minorUnit = report.data?.currency.minor_unit ?? 0;
  return (
    <Card
      title={<h2 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.reportTitle}</h2>}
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
        <Table<Row>
          rowKey={(row) => row.customer.id}
          columns={columns(minorUnit)}
          dataSource={report.data?.rows}
          loading={report.isFetching}
          pagination={false}
          locale={{ emptyText: text.reportEmpty }}
          summary={() =>
            report.data === undefined || report.data.rows.length === 0 ? null : (
              <Table.Summary fixed>
                <TotalsRow totals={report.data.totals} minorUnit={minorUnit} />
              </Table.Summary>
            )
          }
        />
      </Flex>
    </Card>
  );
}
