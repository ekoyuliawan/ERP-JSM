import { Link, getRouteApi } from '@tanstack/react-router';
import {
  Alert,
  Card,
  Empty,
  Flex,
  Form,
  Input,
  Select,
  Table,
  Tag,
  Typography,
  theme,
  type TableColumnsType,
} from 'antd';

import { ExcelExportButton } from '../components/ExcelExportButton';
import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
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
    { title: text.dateLabel, key: 'date', render: (_, line) => formatDate(line.entry_date) },
    {
      title: text.sourceNumberLabel,
      key: 'source',
      // A Jurnal Pembalik carries the number of the document it reverses, and links to it.
      render: (_, line) => (
        <Flex gap="small" align="center" wrap>
          <SourceLink line={line} />
          {line.entry_kind === 'REVERSAL' && <Tag color="warning">{text.reversal}</Tag>}
        </Flex>
      ),
    },
    // The journal's description, and beneath it the line's own memo when it has one.
    {
      title: text.descriptionLabel,
      key: 'description',
      render: (_, line) => (
        <Flex vertical>
          <span>{line.description}</span>
          {line.memo !== undefined && (
            <Typography.Text type="secondary">{line.memo}</Typography.Text>
          )}
        </Flex>
      ),
    },
    {
      title: text.costCenterLabel,
      key: 'cost-center',
      render: (_, { cost_center }) =>
        cost_center === undefined ? '' : text.refLabel(cost_center.code, cost_center.name),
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
      render: (_, line) => formatBalance(line.balance, minorUnit),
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
    <Card
      title={
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.generalLedgerTitle}</h1>
      }
      extra={
        <ExcelExportButton
          download={() => exportGeneralLedger(generalLedgerFilter(search, range))}
          disabled={!chosen || !rangeValid}
        />
      }
    >
      <Form layout="inline" style={{ marginBottom: token.marginMD, rowGap: token.marginSM }}>
        <Form.Item label={text.accountLabel} htmlFor="general-ledger-account">
          <Select
            id="general-ledger-account"
            aria-label={text.accountLabel}
            style={{ minWidth: 260 }}
            showSearch={{ optionFilterProp: 'label' }}
            loading={options.isPending}
            value={chosen ? search.account_id : null}
            options={(options.data?.accounts ?? []).map((a) => ({
              value: a.id,
              label: text.refLabel(a.code, a.name),
            }))}
            onChange={(accountId: string) => {
              refine({ account_id: accountId });
            }}
          />
        </Form.Item>
        <Form.Item label={text.dateFromLabel} htmlFor="general-ledger-date-from">
          <Input
            id="general-ledger-date-from"
            type="date"
            value={range.date_from}
            onChange={(event) => {
              refine({ date_from: event.target.value });
            }}
          />
        </Form.Item>
        <Form.Item label={text.dateToLabel} htmlFor="general-ledger-date-to">
          <Input
            id="general-ledger-date-to"
            type="date"
            value={range.date_to}
            onChange={(event) => {
              refine({ date_to: event.target.value });
            }}
          />
        </Form.Item>
        <Form.Item label={text.costCenterLabel} htmlFor="general-ledger-cost-center">
          <Select
            id="general-ledger-cost-center"
            aria-label={text.costCenterLabel}
            style={{ minWidth: 220 }}
            allowClear
            placeholder={text.allCostCenters}
            loading={options.isPending}
            value={search.cost_center_id === '' ? null : search.cost_center_id}
            options={(options.data?.cost_centers ?? []).map((c) => ({
              value: c.id,
              label: text.refLabel(c.code, c.name),
            }))}
            onChange={(costCenterId: string | null | undefined) => {
              refine({ cost_center_id: costCenterId ?? '' });
            }}
          />
        </Form.Item>
      </Form>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: token.marginMD }}
        title={text.cumulativeNote}
      />
      {!rangeValid && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.invalidRange}
        />
      )}
      {ledger.isError && (
        <Alert
          type="error"
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={text.loadFailed}
        />
      )}
      {!chosen ? (
        <Empty description={text.chooseAccount} />
      ) : (
        rangeValid && (
          <LedgerTable
            ledger={ledger.data}
            loading={ledger.isFetching}
            page={search.page}
            onPage={(page) => {
              void navigate({ search: (prev) => ({ ...prev, page }) });
            }}
          />
        )
      )}
    </Card>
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
      <Table<NumberedLine>
        rowKey="no"
        columns={lineColumns(minorUnit)}
        dataSource={ledger?.items.map((line, index) => ({ ...line, no: first + index + 1 }))}
        loading={loading}
        locale={{ emptyText: text.ledgerEmpty }}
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
    <Link {...source.routes.detail(line.source_id)}>{line.source_number}</Link>
  );
}
