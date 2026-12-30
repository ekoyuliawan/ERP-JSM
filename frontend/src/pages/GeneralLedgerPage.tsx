import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { getRouteApi } from '@tanstack/react-router';
import { Alert, Pagination, Table, theme, Typography, type TableColumnsType } from 'antd';

import { AccountFilter } from '../components/AccountFilter';
import { CostCenterFilter } from '../components/CostCenterFilter';
import { CutText } from '../components/CutText';
import { ReportRangeFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { NoData } from '../components/Page';
import { codeClass, wholeClass } from '../components/pageTable';
import { ReportNotice } from '../components/ReportNotice';
import { ReportPage } from '../components/ReportPage';
import {
  fittedClass,
  growClass,
  pagerClass,
  pinnedRowClass,
  ReportSheet,
} from '../components/ReportSheet';
import { ReportName, ReportTable } from '../components/ReportTable';
import { RequirePermission } from '../components/RequirePermission';
import { StatusLabel } from '../components/StatusLabel';
import { useGeneralLedger, useGeneralLedgerOptions } from '../hooks/useReports';
import { exportGeneralLedger } from '../hooks/useReportExports';
import type { Balance, GeneralLedger, GeneralLedgerLine } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate, formatDateRange } from '../lib/dates';
import { messages } from '../lib/messages';
import { sourceDocumentOf, documentPage } from '../lib/sourceDocuments';
import { formatAmount } from '../lib/money';
import {
  type GeneralLedgerSearch,
  generalLedgerFilter,
  generalLedgerPageSize,
  generalLedgerQuery,
  isRangeValid,
  reportRange,
} from '../lib/reportSearch';
import { DocumentNumber } from '../components/DocumentNumber';

const text = messages.reports;
const route = getRouteApi('/shell/finance/general-ledger');

export function GeneralLedgerPage() {
  return (
    <RequirePermission permission="journal_entry.read">
      <GeneralLedgerContent />
    </RequirePermission>
  );
}

/** "12.500.000,50 D": the amount and the side it lies on; a zero balance has no side. */
function formatBalance(balance: Balance, minorUnit: number): string {
  const amount = formatAmount(balance.amount, minorUnit);
  return balance.side === undefined ? amount : `${amount}\u00a0${text.sideShort[balance.side]}`;
}

/**
 * A row of the ledger on screen: its opening balance, a line with its place in the whole range, or
 * the words that there is none.
 */
type LedgerRow =
  | { key: string; kind: 'opening'; date: string; balance: Balance }
  | { key: string; kind: 'line'; line: GeneralLedgerLine }
  | { key: string; kind: 'empty' };

const openingId = 'general-ledger-opening';
const closingId = 'general-ledger-closing';
const columnCount = 7;

function lineColumns(minorUnit: number, gap: number): TableColumnsType<LedgerRow> {
  const amountOn = (row: LedgerRow, side: GeneralLedgerLine['side']) =>
    row.kind === 'line' && row.line.side === side ? formatAmount(row.line.amount, minorUnit) : '';
  // The words of an empty ledger run across the table; the other columns of its row give way.
  const cell = (row: LedgerRow) => ({ colSpan: row.kind === 'empty' ? 0 : 1 });
  return [
    {
      title: text.dateLabel,
      key: 'date',
      onCell: (row) => ({ colSpan: row.kind === 'empty' ? columnCount : 1 }),
      render: (_, row) => {
        switch (row.kind) {
          case 'opening':
            return <span className={wholeClass}>{formatDate(row.date)}</span>;
          case 'line':
            return <span className={wholeClass}>{formatDate(row.line.entry_date)}</span>;
          case 'empty':
            return text.ledgerEmpty;
        }
      },
    },
    {
      title: text.sourceNumberLabel,
      key: 'source',
      onCell: cell,
      // A Jurnal Pembalik carries the number of the document it reverses, and links to it.
      render: (_, row) => (row.kind === 'line' ? <SourceLink line={row.line} /> : ''),
    },
    // The journal's description, then the line's own memo when it has one.
    {
      title: text.descriptionLabel,
      key: 'description',
      className: growClass,
      onCell: cell,
      render: (_, row) => {
        if (row.kind === 'opening') {
          return <span id={openingId}>{text.openingBalance}</span>;
        }
        if (row.kind === 'empty') {
          return '';
        }
        const { description, memo, entry_kind } = row.line;
        const reversal = entry_kind === 'REVERSAL';
        const whole = [reversal ? text.reversal : undefined, description, memo]
          .filter((part) => part !== undefined)
          .join(' · ');
        return (
          <ReportName whole={whole}>
            {reversal && (
              <>
                {/* As far from the words after it as a label from its value. */}
                <span style={{ marginInlineEnd: gap }}>
                  <StatusLabel Icon={ArrowUUpLeftIcon} tone="attention">
                    {text.reversal}
                  </StatusLabel>
                </span>{' '}
              </>
            )}
            <span>{description}</span>
            {memo !== undefined && (
              <Typography.Text type="secondary">
                {' · '}
                <span>{memo}</span>
              </Typography.Text>
            )}
          </ReportName>
        );
      },
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      onCell: cell,
      render: (_, row) => {
        if (row.kind !== 'line' || row.line.cost_center === undefined) {
          return '';
        }
        const { code, name } = row.line.cost_center;
        return (
          <div className={fittedClass}>
            <CutText whole={text.refLabel(code, name)} />
          </div>
        );
      },
    },
    {
      title: text.debit,
      key: 'debit',
      align: 'right',
      onCell: cell,
      render: (_, row) => amountOn(row, 'DEBIT'),
    },
    {
      title: text.credit,
      key: 'credit',
      align: 'right',
      onCell: cell,
      render: (_, row) => amountOn(row, 'CREDIT'),
    },
    {
      title: text.balanceLabel,
      key: 'balance',
      align: 'right',
      onCell: cell,
      render: (_, row) => {
        switch (row.kind) {
          case 'opening':
            return (
              <strong aria-labelledby={openingId}>{formatBalance(row.balance, minorUnit)}</strong>
            );
          case 'line':
            return formatBalance(row.line.balance, minorUnit);
          case 'empty':
            return '';
        }
      },
    },
  ];
}

function GeneralLedgerContent() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const options = useGeneralLedgerOptions();
  const range = reportRange(search, new Date());
  const rangeValid = isRangeValid(range);
  const chosen = search.account_id !== '';
  const ledger = useGeneralLedger(generalLedgerQuery(search, range), chosen && rangeValid);

  if (
    options.error instanceof PermissionDeniedError ||
    ledger.error instanceof PermissionDeniedError
  ) {
    return <Forbidden />;
  }

  const period = formatDateRange(range.date_from, range.date_to);
  const account = options.data?.accounts.find(({ id }) => id === search.account_id);
  const costCenter = options.data?.cost_centers.find(({ id }) => id === search.cost_center_id);
  const filterValue = messages.documentList.filterValue;
  // Of a long ledger paper holds the page on screen, between the balances of the whole range.
  const firstShown = (search.page - 1) * generalLedgerPageSize + 1;
  const linesShown =
    ledger.data !== undefined && ledger.data.total > ledger.data.items.length
      ? text.linesShown(firstShown, firstShown + ledger.data.items.length - 1, ledger.data.total)
      : undefined;

  // A different filter has different pages, so it starts from the first.
  const refine = (change: Partial<GeneralLedgerSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change, page: 1 }) });
  };

  return (
    <ReportPage
      title={text.generalLedgerTitle}
      subtitle={
        ledger.data === undefined ? period : text.subtitle(period, ledger.data.currency.code)
      }
      choices={[
        account && filterValue(text.accountLabel, text.refLabel(account.code, account.name)),
        costCenter &&
          filterValue(text.costCenterLabel, text.refLabel(costCenter.code, costCenter.name)),
        linesShown,
      ]}
      actions={
        <ExcelExportButton
          download={() => exportGeneralLedger(generalLedgerFilter(search, range))}
          disabled={!chosen || !rangeValid}
        />
      }
      options={options}
      filters={
        <>
          <AccountFilter
            id="general-ledger-account"
            value={search.account_id}
            choices={options.data?.accounts ?? []}
            loading={options.isPending}
            onChange={(accountId) => {
              refine({ account_id: accountId });
            }}
          />
          <ReportRangeFilter idPrefix="general-ledger" range={range} onChange={refine} />
          <CostCenterFilter
            id="general-ledger-cost-center"
            value={search.cost_center_id}
            choices={options.data?.cost_centers ?? []}
            loading={options.isPending}
            onChange={(costCenterId) => {
              refine({ cost_center_id: costCenterId });
            }}
          />
        </>
      }
      note={text.cumulativeNote}
    >
      {!rangeValid && (
        <ReportNotice>
          <Alert type="warning" showIcon title={text.invalidRange} />
        </ReportNotice>
      )}
      {!chosen
        ? // Not once the Accounts could not be loaded, where there is none to choose.
          (options.data !== undefined || options.errorUpdateCount === 0) && (
            <NoData filtered={false}>{text.chooseAccount}</NoData>
          )
        : rangeValid && (
            <LoadedContent fill message={text.loadFailed} query={ledger}>
              {(loading) => (
                <LedgerTable
                  ledger={ledger.data}
                  loading={loading}
                  page={search.page}
                  onPage={(page) => {
                    void navigate({ search: (prev) => ({ ...prev, page }) });
                  }}
                />
              )}
            </LoadedContent>
          )}
    </ReportPage>
  );
}

interface LedgerTableProps {
  ledger: GeneralLedger | undefined;
  loading: boolean;
  page: number;
  onPage: (page: number) => void;
}

/** The lines under the opening balance, and at the foot the closing balance and the pages. */
function LedgerTable({ ledger, loading, page, onPage }: LedgerTableProps) {
  const { token } = theme.useToken();
  const minorUnit = ledger?.currency.minor_unit ?? 0;
  const first = (page - 1) * generalLedgerPageSize;
  return (
    <ReportSheet
      label={text.generalLedgerTitle}
      footAtEnd
      foot={
        ledger !== undefined &&
        ledger.total > 0 && (
          <Pagination
            size="small"
            className={pagerClass}
            align="end"
            current={page}
            pageSize={generalLedgerPageSize}
            total={ledger.total}
            showSizeChanger={false}
            showTotal={(total) => text.total(total)}
            onChange={onPage}
          />
        )
      }
    >
      <ReportTable<LedgerRow>
        label={text.generalLedgerTitle}
        rowKey="key"
        columns={lineColumns(minorUnit, token.marginXS)}
        dataSource={ledger === undefined ? undefined : ledgerRows(ledger, first)}
        loading={loading}
        rowClassName={(row) => (row.kind === 'opening' ? pinnedRowClass : '')}
        {...(ledger !== undefined && {
          summary: () => (
            <Table.Summary.Row>
              <Table.Summary.Cell index={0} colSpan={columnCount - 1}>
                <span id={closingId}>{text.closingBalance}</span>
              </Table.Summary.Cell>
              <Table.Summary.Cell index={columnCount - 1} align="right">
                <strong aria-labelledby={closingId}>
                  {formatBalance(ledger.closing_balance, minorUnit)}
                </strong>
              </Table.Summary.Cell>
            </Table.Summary.Row>
          ),
        })}
      />
    </ReportSheet>
  );
}

function ledgerRows(ledger: GeneralLedger, first: number): LedgerRow[] {
  const opening: LedgerRow = {
    key: 'opening',
    kind: 'opening',
    date: ledger.date_from,
    balance: ledger.opening_balance,
  };
  const lines: LedgerRow[] = ledger.items.map((line, index) => ({
    key: String(first + index + 1),
    kind: 'line',
    line,
  }));
  return [opening, ...(lines.length === 0 ? [{ key: 'empty', kind: 'empty' as const }] : lines)];
}

/** The source document's number, linking to it when it is a Source Document with a page. */
function SourceLink({ line }: { line: GeneralLedgerLine }) {
  const source = sourceDocumentOf(line.source_type);
  return source === undefined ? (
    line.source_number
  ) : (
    <DocumentNumber page={documentPage(source, line.source_id)} className={codeClass}>
      {line.source_number}
    </DocumentNumber>
  );
}
