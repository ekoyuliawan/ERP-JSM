import { Link } from '@tanstack/react-router';
import { Alert, Table, theme, Typography, type TableColumnsType } from 'antd';

import { useMe } from '../hooks/useAuth';
import type { Permission, VATLedger, VATReport, VATRow, VATSection } from '../lib/api/client';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatStatementAmount, subtractAmounts } from '../lib/money';
import { can } from '../lib/permissions';
import { FigureList } from './FigureList';
import { wholeClass } from './pageTable';
import { ReportName, ReportTable } from './ReportTable';
import { RowsTitle } from './RowsTitle';

const text = messages.vatReport;

const readPermissions: Record<VATRow['kind'], Permission> = {
  SALES_INVOICE: 'sales_invoice.read',
  CREDIT_NOTE: 'credit_note.read',
  AP_BILL: 'ap_bill.read',
  VENDOR_DEPOSIT: 'vendor_deposit.read',
};

/** The document number, opening the document it names. */
function DocumentLink({ row }: { row: VATRow }) {
  const label = row.document_number;
  switch (row.kind) {
    case 'SALES_INVOICE':
      return (
        <Link to="/sales/invoices/$salesInvoiceId" params={{ salesInvoiceId: row.document_id }}>
          {label}
        </Link>
      );
    case 'CREDIT_NOTE':
      return (
        <Link to="/sales/credit-notes/$creditNoteId" params={{ creditNoteId: row.document_id }}>
          {label}
        </Link>
      );
    case 'AP_BILL':
      return (
        <Link to="/purchasing/bills/$apBillId" params={{ apBillId: row.document_id }}>
          {label}
        </Link>
      );
    case 'VENDOR_DEPOSIT':
      return (
        <Link
          to="/purchasing/deposits/$vendorDepositId"
          params={{ vendorDepositId: row.document_id }}
        >
          {label}
        </Link>
      );
  }
}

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
                section={section}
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
            section={{ rows: data.voided_later, total_dpp: '0', total_ppn: '0' }}
            minorUnit={minorUnit}
            loading={loading}
            printed={printed}
            unsummed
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
  section: VATSection | undefined;
  minorUnit: number;
  loading: boolean;
  printed: boolean;
  /** No Jumlah row: its rows are no part of the sum. */
  unsummed?: boolean;
}

function VATTable({
  title,
  party,
  section,
  minorUnit,
  loading,
  printed,
  unsummed = false,
}: VATTableProps) {
  const me = useMe();
  const money = (amount: string) => formatStatementAmount(amount, minorUnit);
  const linked = (row: VATRow) =>
    !printed && me.data !== undefined && can(me.data, readPermissions[row.kind]);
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
            {linked(row) ? <DocumentLink row={row} /> : row.document_number}
          </span>
          <Sub printed={printed}>{formatDate(row.document_date)}</Sub>
          {row.void_date != null && (
            <Sub printed={printed}>{text.voidedOn(formatDate(row.void_date))}</Sub>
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
      dataSource={section?.rows}
      loading={loading}
      emptyText={text.empty(title)}
      summary={() =>
        unsummed || section === undefined || section.rows.length === 0 ? null : (
          <Table.Summary.Row>
            <Table.Summary.Cell index={0} colSpan={3}>
              <strong>{text.subtotal}</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={3} align="right">
              <strong>{money(section.total_dpp)}</strong>
            </Table.Summary.Cell>
            <Table.Summary.Cell index={4} align="right">
              <strong>{money(section.total_ppn)}</strong>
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
  /** What the report sums for the Account. */
  reported: string;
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
    {
      name: text.output,
      ledger: data.output_ledger,
      reported: subtractAmounts(data.output.total_ppn, data.credit_notes.total_ppn),
    },
    { name: text.input, ledger: data.input_ledger, reported: data.input.total_ppn },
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
          render: (_, { name, ledger }) =>
            `${name} — ${
              ledger.account === null
                ? text.ledgerUnmapped
                : `${ledger.account.code} ${ledger.account.name}`
            }`,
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
          render: (_, { reported }) => money(reported),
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
