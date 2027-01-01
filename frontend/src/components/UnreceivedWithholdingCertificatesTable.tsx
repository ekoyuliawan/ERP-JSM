import { Table, type TableColumnsType } from 'antd';

import type {
  UnreceivedWithholdingCertificateAging,
  UnreceivedWithholdingCertificates,
} from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { unfilledClass } from './ReportSheet';
import { ReportName, ReportTable } from './ReportTable';

const text = messages.withholdingCertificates;
const { refLabel } = messages.documentForm;

type Row = UnreceivedWithholdingCertificates['rows'][number];

const buckets = ['age_0_30', 'age_31_60', 'age_61_90', 'age_over_90'] as const;

function columns(minorUnit: number, unfilled: boolean): TableColumnsType<Row> {
  const amount = (value: string) => formatAmount(value, minorUnit);
  return [
    {
      title: text.reportCustomer,
      key: 'customer',
      render: (_, { customer }) => (
        <ReportName>{refLabel(customer.code, customer.name)}</ReportName>
      ),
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
      ...(unfilled && { className: unfilledClass }),
      render: (_: unknown, { aging }: Row) => amount(aging[bucket]),
    })),
    {
      title: text.reportTotal,
      key: 'total',
      align: 'right',
      ...(unfilled && { className: unfilledClass }),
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

interface UnreceivedWithholdingCertificatesTableProps {
  /** Undefined while there is no report to show. */
  data: UnreceivedWithholdingCertificates | undefined;
  loading: boolean;
  /** On paper. */
  printed?: boolean;
}

/** Bukti Potong not yet handed over, a row per Pelanggan by the age of the money, then the total. */
export function UnreceivedWithholdingCertificatesTable({
  data,
  loading,
  printed,
}: UnreceivedWithholdingCertificatesTableProps) {
  const minorUnit = data?.currency.minor_unit ?? 0;
  return (
    <ReportTable<Row>
      label={text.reportTitle}
      printed={printed}
      rowKey={(row) => row.customer.id}
      columns={columns(minorUnit, data?.rows.length === 0)}
      dataSource={data?.rows}
      loading={loading}
      emptyText={text.reportEmpty}
      summary={() =>
        data === undefined || data.rows.length === 0 ? null : (
          <Table.Summary fixed>
            <TotalsRow totals={data.totals} minorUnit={minorUnit} />
          </Table.Summary>
        )
      }
    />
  );
}
