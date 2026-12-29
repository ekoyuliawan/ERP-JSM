import { Link } from '@tanstack/react-router';
import { Alert, Table, theme, Typography, type TableColumnsType } from 'antd';

import { useMe } from '../hooks/useAuth';
import type { VATLedger, VATReport, VATRow, VATSection } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatStatementAmount } from '../lib/money';
import { can } from '../lib/permissions';
import { documentPermission, sourceDocuments } from '../lib/sourceDocuments';
import { FigureList } from './FigureList';
import { wholeClass } from './pageTable';
import { ReportName, ReportTable } from './ReportTable';
import { RowsTitle } from './RowsTitle';

const text = messages.vatReport;

interface VATViewProps {
  /** Undefined while there is no report to show. */
  data: VATReport | undefined;
  loading: boolean;
  printed?: boolean | undefined;
}

/** A Laporan PPN: what it sums up to, each section's documents, and the ledger beside it. */
export function VATReportView({ data, loading, printed = false }: VATViewProps) {
  const { token } = theme.useToken();
  const minorUnit = data?.currency.minor_unit ?? 0;
  const money = (amount: string) => formatStatementAmount(amount, minorUnit);
  const overpaid = data?.balance.startsWith('-') === true;
  const sections: {
    title: string;
    party: string;
    section: VATSection | undefined;
    /** Left out of the report when it has no row, as it is no part of the sum. */
    optional?: boolean;
  }[] = [
    { title: text.output, party: text.customerColumn, section: data?.output },
    { title: text.creditNotes, party: text.customerColumn, section: data?.credit_notes },
    { title: text.input, party: text.vendorColumn, section: data?.input },
    {
      title: text.outputNotReceived,
      party: text.customerColumn,
      section: data?.output_not_received,
      optional: true,
    },
    {
      title: text.inputWithoutTaxInvoice,
      party: text.vendorColumn,
      section: data?.input_without_tax_invoice,
      optional: true,
    },
    {
      title: text.inputNotCreditable,
      party: text.vendorColumn,
      section: data?.input_not_creditable,
      optional: true,
    },
  ];
  return (
    <>
      {data !== undefined && (
        <section
          aria-label={text.summary}
          style={{ maxWidth: token.screenXS, marginBottom: token.marginLG }}
        >
          <FigureList
            figures={[
              { label: text.output, value: money(data.output.total_ppn) },
              { label: text.creditNotes, value: money(data.credit_notes.total_ppn) },
              { label: text.input, value: money(data.input.total_ppn) },
              {
                label: overpaid ? text.overpaid : text.underpaid,
                value: money(overpaid ? data.balance.slice(1) : data.balance),
                strong: true,
              },
            ]}
          />
        </section>
      )}
      {sections.map(
        ({ title, party, section, optional = false }) =>
          !(optional && (section === undefined || section.rows.length === 0)) && (
            <section key={title} aria-label={title}>
              <RowsTitle>{title}</RowsTitle>
              <VATTable
                title={title}
                party={party}
                rows={section?.rows}
                totals={section}
                minorUnit={minorUnit}
                loading={loading}
                printed={printed}
              />
            </section>
          ),
      )}
      {data !== undefined && data.voided_later.length > 0 && (
        <section aria-label={text.voidedLater}>
          <RowsTitle>{text.voidedLater}</RowsTitle>
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: token.marginSM }}
            title={text.voidedLaterWarning}
          />
          <VATTable
            title={text.voidedLater}
            party={text.partyColumn}
            rows={data.voided_later}
            minorUnit={minorUnit}
            loading={loading}
            printed={printed}
          />
        </section>
      )}
      {data !== undefined && (
        <section aria-label={text.ledgerTitle}>
          <RowsTitle>{text.ledgerTitle}</RowsTitle>
          <LedgerTable data={data} minorUnit={minorUnit} printed={printed} />
          <Typography.Paragraph
            {...(!printed && { type: 'secondary' })}
            style={{ marginTop: token.marginSM }}
          >
            {text.ledgerNote}
          </Typography.Paragraph>
        </section>
      )}
    </>
  );
}

/** A second line under the first, fainter on screen only: faint ink does not read on paper. */
function Sub({ printed, children }: { printed: boolean; children: string }) {
  return (
    <div>
      <Typography.Text {...(!printed && { type: 'secondary' })}>{children}</Typography.Text>
    </div>
  );
}

interface VATTableProps {
  title: string;
  party: string;
  /** Undefined while there is no report to show. */
  rows: VATRow[] | undefined;
  /** What the Jumlah row says; absent where the rows are no part of the sum. */
  totals?: Pick<VATSection, 'total_dpp' | 'total_ppn'> | undefined;
  minorUnit: number;
  loading: boolean;
  printed: boolean;
}

function VATTable({ title, party, rows, totals, minorUnit, loading, printed }: VATTableProps) {
  const me = useMe();
  const money = (amount: string) => formatStatementAmount(amount, minorUnit);
  const linked = (row: VATRow) =>
    !printed &&
    me.data !== undefined &&
    can(me.data, documentPermission(sourceDocuments[row.kind], 'read'));
  const columns: TableColumnsType<VATRow> = [
    {
      title: text.taxInvoiceColumn,
      key: 'tax-invoice',
      render: (_, row) => (
        <>
          <span className={wholeClass}>{row.tax_invoice_number ?? text.taxInvoiceMissing}</span>
          {row.tax_invoice_date != null && (
            <Sub printed={printed}>{formatDate(row.tax_invoice_date)}</Sub>
          )}
          {row.late_credit && (
            <div>
              <Typography.Text {...(printed ? { strong: true } : { type: 'warning' })}>
                {text.lateCredit}
              </Typography.Text>
            </div>
          )}
        </>
      ),
    },
    {
      title: text.documentColumn,
      key: 'document',
      render: (_, row) => (
        <>
          <span className={wholeClass}>
            {linked(row) ? (
              <Link {...sourceDocuments[row.kind].routes.detail(row.document_id)}>
                {row.document_number}
              </Link>
            ) : (
              row.document_number
            )}
          </span>
          <Sub printed={printed}>{formatDate(row.document_date)}</Sub>
          {row.void_date != null && (
            <Sub printed={printed}>
              {(row.receipt_voided ? text.receiptVoidedOn : text.voidedOn)(
                formatDate(row.void_date),
              )}
            </Sub>
          )}
        </>
      ),
    },
    {
      title: party,
      key: 'party',
      render: (_, row) => (
        <>
          <ReportName short>{row.party_name}</ReportName>
          {row.party_npwp != null && <Sub printed={printed}>{text.npwp(row.party_npwp)}</Sub>}
        </>
      ),
    },
    {
      title: text.dppColumn,
      key: 'dpp',
      align: 'right',
      render: (_, row) => money(row.dpp),
    },
    {
      title: text.ppnColumn,
      key: 'ppn',
      align: 'right',
      render: (_, row) => money(row.ppn),
    },
  ];
  return (
    <ReportTable<VATRow>
      label={title}
      printed={printed}
      rowKey="document_id"
      paper={{ bordered: true, size: 'small' }}
      columns={columns}
      dataSource={rows}
      loading={loading}
      emptyText={text.empty(title)}
      summary={() =>
        totals === undefined || rows === undefined || rows.length === 0 ? null : (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={3}>
              <strong>{text.subtotal}</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={3} align="right">
              <strong>{money(totals.total_dpp)}</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={4} align="right">
              <strong>{money(totals.total_ppn)}</strong>
            </Table.Summary.Cell>
          </Table.Summary.Row>
        )
      }
    />
  );
}

interface LedgerRow {
  name: string;
  ledger: VATLedger;
}

function LedgerTable({
  data,
  minorUnit,
  printed,
}: {
  data: VATReport;
  minorUnit: number;
  printed: boolean;
}) {
  const money = (amount: string | null) =>
    amount === null ? '' : formatStatementAmount(amount, minorUnit);
  const rows: LedgerRow[] = [
    { name: text.output, ledger: data.output_ledger },
    { name: text.input, ledger: data.input_ledger },
  ];
  return (
    <ReportTable<LedgerRow>
      label={text.ledgerTitle}
      printed={printed}
      rowKey="name"
      paper={{ bordered: true, size: 'small' }}
      columns={[
        {
          title: text.ledgerAccountColumn,
          key: 'account',
          render: (_, { name, ledger }) => (
            <ReportName>
              {`${name} — ${
                ledger.account === null
                  ? text.ledgerUnmapped
                  : `${ledger.account.code} ${ledger.account.name}`
              }`}
            </ReportName>
          ),
        },
        {
          title: text.ledgerMovementColumn,
          key: 'movement',
          align: 'right',
          render: (_, { ledger }) => money(ledger.movement),
        },
        {
          title: text.ledgerReportColumn,
          key: 'reported',
          align: 'right',
          render: (_, { ledger }) => money(ledger.reported),
        },
        {
          title: text.ledgerDifferenceColumn,
          key: 'difference',
          align: 'right',
          render: (_, { ledger }) => money(ledger.difference),
        },
      ]}
      dataSource={rows}
      loading={false}
    />
  );
}
