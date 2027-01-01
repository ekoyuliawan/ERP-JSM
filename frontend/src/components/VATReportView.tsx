import { Alert, Table, theme, Typography, type TableColumnsType } from 'antd';

import type { VATLedger, VATReport, VATRow, VATSection } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatStatementAmount } from '../lib/money';
import { documentPage, sourceDocuments } from '../lib/sourceDocuments';
import { DocumentNumber } from './DocumentNumber';
import { FigureList } from './FigureList';
import { wholeClass } from './pageTable';
import { growClass, heldClass, resultClass, resultStrongClass, unfilledClass } from './ReportSheet';
import { ReportName, ReportTable } from './ReportTable';
import { RowsTitle } from './RowsTitle';
import { refLabel } from '../lib/messages/shared';

const text = messages.vatReport;

interface VATViewProps {
  /** Undefined while there is no report to show. */
  data: VATReport | undefined;
  loading: boolean;
  printed?: boolean | undefined;
}

/** What a Laporan PPN sums up to, ending in what is owed or overpaid. */
function figuresOf(data: VATReport) {
  const money = (amount: string) => formatStatementAmount(amount, data.currency.minor_unit);
  const overpaid = data.balance.startsWith('-');
  return [
    { label: text.output, value: money(data.output.total_ppn) },
    { label: text.creditNotes, value: money(data.credit_notes.total_ppn) },
    { label: text.input, value: money(data.input.total_ppn) },
    {
      label: overpaid ? text.overpaid : text.underpaid,
      value: money(overpaid ? data.balance.slice(1) : data.balance),
      strong: true,
    },
  ];
}

/** The same at the foot of the report on screen, so it is seen whatever is scrolled to. */
export function VATResult({ data }: { data: VATReport }) {
  return (
    <section aria-label={text.summary}>
      <dl className={resultClass}>
        {figuresOf(data).map(({ label, value, strong = false }) => (
          <div key={label}>
            <dt className={strong ? resultStrongClass : undefined}>{label}</dt>
            <dd className={strong ? resultStrongClass : undefined}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/**
 * A Laporan PPN: each section's documents and the ledger beside it, under what it sums up to on
 * paper; on screen that stands at the foot (VATResult).
 */
export function VATReportView({ data, loading, printed = false }: VATViewProps) {
  const { token } = theme.useToken();
  const minorUnit = data?.currency.minor_unit ?? 0;
  const sections: {
    title: string;
    party: string;
    section: VATSection | undefined;
    /** Left out of the report when it has no row, as it is no part of the sum. */
    optional?: boolean;
    note?: string;
  }[] = [
    { title: text.output, party: text.customerColumn, section: data?.output },
    { title: text.creditNotes, party: text.customerColumn, section: data?.credit_notes },
    {
      title: text.outputCollected,
      party: text.customerColumn,
      section: data?.output_collected,
      optional: true,
      note: text.outputCollectedNote,
    },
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
      {printed && data !== undefined && (
        <section
          aria-label={text.summary}
          style={{ maxWidth: token.screenXS, marginBottom: token.marginLG }}
        >
          <FigureList figures={figuresOf(data)} />
        </section>
      )}
      {sections.map(
        ({ title, party, section, optional = false, note }) =>
          !(optional && (section === undefined || section.rows.length === 0)) && (
            <section key={title} aria-label={title}>
              <RowsTitle>{title}</RowsTitle>
              {note !== undefined && <SectionNote printed={printed}>{note}</SectionNote>}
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
          <SectionNote printed={printed} below>
            {text.ledgerNote}
          </SectionNote>
        </section>
      )}
    </>
  );
}

/** What a section has to say beside its rows, above them or `below`. */
function SectionNote({
  printed,
  below = false,
  children,
}: {
  printed: boolean;
  below?: boolean;
  children: string;
}) {
  const { token } = theme.useToken();
  return (
    <Typography.Paragraph
      {...(!printed && { type: 'secondary' })}
      // Above its rows it starts where the section's title does; below a table it is set in a little.
      style={
        below
          ? { marginTop: token.marginSM, paddingInline: printed ? 0 : token.paddingSM }
          : { marginBottom: token.marginXS }
      }
    >
      {children}
    </Typography.Paragraph>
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
  const money = (amount: string) => formatStatementAmount(amount, minorUnit);
  const unfilled = rows?.length === 0 && { className: unfilledClass };
  // With no row, a number of each format holds its column, so the words after it stay put.
  const headed = (title: string, sample: string) =>
    rows?.length === 0 ? (
      <span className={heldClass} data-held={sample}>
        {title}
      </span>
    ) : (
      title
    );
  const columns: TableColumnsType<VATRow> = [
    {
      title: headed(text.taxInvoiceColumn, '010.000-26.00000001'),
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
      title: headed(text.documentColumn, 'INV/2026/04/0001'),
      key: 'document',
      render: (_, row) => (
        <>
          <span className={wholeClass}>
            {printed ? (
              row.document_number
            ) : (
              <DocumentNumber page={documentPage(sourceDocuments[row.kind], row.document_id)}>
                {row.document_number}
              </DocumentNumber>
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
      className: growClass,
      render: (_, row) => (
        <>
          <ReportName short={printed}>{row.party_name}</ReportName>
          {row.party_npwp != null && <Sub printed={printed}>{text.npwp(row.party_npwp)}</Sub>}
        </>
      ),
    },
    {
      title: text.dppColumn,
      key: 'dpp',
      align: 'right',
      ...unfilled,
      render: (_, row) => money(row.dpp),
    },
    {
      title: text.ppnColumn,
      key: 'ppn',
      align: 'right',
      ...unfilled,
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
          className: growClass,
          render: (_, { name, ledger }) => (
            <ReportName>
              {`${name}: ${
                ledger.account === null
                  ? text.ledgerUnmapped
                  : refLabel(ledger.account.code, ledger.account.name)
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
