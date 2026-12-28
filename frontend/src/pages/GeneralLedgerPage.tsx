import { ArrowUUpLeftIcon } from '@phosphor-icons/react/dist/csr/ArrowUUpLeft';
import { Link, getRouteApi } from '@tanstack/react-router';
import { Alert, Flex, Typography, theme, type TableColumnsType } from 'antd';

import { AccountFilter } from '../components/AccountFilter';
import { CostCenterFilter } from '../components/CostCenterFilter';
import { ReportRangeFilter } from '../components/DateFilter';
import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { LoadedContent } from '../components/LoadedContent';
import { NoData } from '../components/Page';
import { codeClass, sidedClass, wholeClass } from '../components/pageTable';
import { ReportPage } from '../components/ReportPage';
import { ReportName, ReportTable } from '../components/ReportTable';
import { RequirePermission } from '../components/RequirePermission';
import { StatusLabel } from '../components/StatusLabel';
import { useGeneralLedger, useGeneralLedgerOptions } from '../hooks/useReports';
import { exportGeneralLedger } from '../hooks/useReportExports';
import type { Balance, GeneralLedger, GeneralLedgerLine } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { sourceDocumentOf } from '../lib/sourceDocuments';
import { formatAmount } from '../lib/money';
import {
  type GeneralLedgerSearch,
  generalLedgerFilter,
  generalLedgerPageSize,
  generalLedgerQuery,
  isRangeValid,
  reportRange,
} from '../lib/reportSearch';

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
  return balance.side === undefined ? amount : `${amount} ${text.sideShort[balance.side]}`;
}

/** A line with its place in the whole range, which is also its row key. */
interface NumberedLine extends GeneralLedgerLine {
  no: number;
}

function lineColumns(minorUnit: number): TableColumnsType<NumberedLine> {
  const amountOn = (line: NumberedLine, side: GeneralLedgerLine['side']) =>
    line.side === side ? formatAmount(line.amount, minorUnit) : '';
  return [
    {
      title: text.dateLabel,
      key: 'date',
      render: (_, line) => <span className={wholeClass}>{formatDate(line.entry_date)}</span>,
    },
    {
      title: text.sourceNumberLabel,
      key: 'source',
      // A Jurnal Pembalik carries the number of the document it reverses, and links to it.
      render: (_, line) => (
        <Flex gap="small" align="center" wrap>
          <SourceLink line={line} />
          {line.entry_kind === 'REVERSAL' && (
            <StatusLabel Icon={ArrowUUpLeftIcon} tone="submitted">
              {text.reversal}
            </StatusLabel>
          )}
        </Flex>
      ),
    },
    // The journal's description, and beneath it the line's own memo when it has one.
    {
      title: text.descriptionLabel,
      key: 'description',
      render: (_, line) => (
        <ReportName>
          <Flex vertical>
            <span>{line.description}</span>
            {line.memo !== undefined && (
              <Typography.Text type="secondary">{line.memo}</Typography.Text>
            )}
          </Flex>
        </ReportName>
      ),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? (
          ''
        ) : (
          <ReportName short>{text.refLabel(cost_center.code, cost_center.name)}</ReportName>
        ),
    },
    {
      title: text.debit,
      key: 'debit',
      align: 'right',
      render: (_, line) => amountOn(line, 'DEBIT'),
    },
    {
      title: text.credit,
      key: 'credit',
      align: 'right',
      render: (_, line) => amountOn(line, 'CREDIT'),
    },
    {
      title: text.balanceLabel,
      key: 'balance',
      align: 'right',
      render: (_, line) => (
        <span className={sidedClass}>{formatBalance(line.balance, minorUnit)}</span>
      ),
    },
  ];
}

function GeneralLedgerContent() {
  const { token } = theme.useToken();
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

  // A different filter has different pages, so it starts from the first.
  const refine = (change: Partial<GeneralLedgerSearch>) => {
    void navigate({ search: (prev) => ({ ...prev, ...change, page: 1 }) });
  };

  return (
    <ReportPage
      title={text.generalLedgerTitle}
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
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.invalidRange}
        />
      )}
      {!chosen
        ? // Not once the Accounts could not be loaded, where there is none to choose.
          (options.data !== undefined || options.errorUpdateCount === 0) && (
            <NoData filtered={false}>{text.chooseAccount}</NoData>
          )
        : rangeValid && (
            <LoadedContent message={text.loadFailed} query={ledger}>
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

function LedgerTable({ ledger, loading, page, onPage }: LedgerTableProps) {
  const { token } = theme.useToken();
  const minorUnit = ledger?.currency.minor_unit ?? 0;
  const first = (page - 1) * generalLedgerPageSize;
  return (
    <>
      {ledger !== undefined && (
        <Flex gap={token.marginXL} style={{ marginBottom: token.marginSM }}>
          <Typography.Text>
            <span id="general-ledger-opening">{text.openingBalance}</span>:{' '}
            <strong aria-labelledby="general-ledger-opening">
              {formatBalance(ledger.opening_balance, minorUnit)}
            </strong>
          </Typography.Text>
          <Typography.Text>
            <span id="general-ledger-closing">{text.closingBalance}</span>:{' '}
            <strong aria-labelledby="general-ledger-closing">
              {formatBalance(ledger.closing_balance, minorUnit)}
            </strong>
          </Typography.Text>
        </Flex>
      )}
      <ReportTable<NumberedLine>
        label={text.generalLedgerTitle}
        rowKey="no"
        columns={lineColumns(minorUnit)}
        dataSource={ledger?.items.map((line, index) => ({ ...line, no: first + index + 1 }))}
        loading={loading}
        emptyText={text.ledgerEmpty}
        pagination={{
          current: page,
          pageSize: generalLedgerPageSize,
          total: ledger?.total ?? 0,
          showSizeChanger: false,
          showTotal: (total) => text.total(total),
          onChange: onPage,
        }}
      />
    </>
  );
}

/** The source document's number, linking to it when it is a Source Document with a page. */
function SourceLink({ line }: { line: GeneralLedgerLine }) {
  const source = sourceDocumentOf(line.source_type);
  return source === undefined ? (
    line.source_number
  ) : (
    <Link {...source.routes.detail(line.source_id)} className={codeClass}>
      {line.source_number}
    </Link>
  );
}
