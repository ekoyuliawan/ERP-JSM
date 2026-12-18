import { Link, getRouteApi } from '@tanstack/react-router';
import {
  Alert,
  Button,
  Card,
  Flex,
  Select,
  Spin,
  Table,
  type TableColumnsType,
  Tag,
  theme,
} from 'antd';
import { useState } from 'react';

import { Forbidden } from '../components/Forbidden';
import { RequirePermission } from '../components/RequirePermission';
import { StartBankReconciliationDialog } from '../components/StartBankReconciliationDialog';
import { useMe } from '../hooks/useAuth';
import {
  useBankReconciliationFormOptions,
  useBankReconciliations,
} from '../hooks/useBankReconciliations';
import type { BankReconciliationSummary } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { bankReconciliationPageSize } from '../lib/bankReconciliation';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';

const text = messages.bankReconciliations;
const route = getRouteApi('/shell/cash-bank/reconciliations');

function columns(minorUnit: number): TableColumnsType<BankReconciliationSummary> {
  return [
    {
      title: text.cashAccountLabel,
      key: 'cash-account',
      render: (_, { cash_account }) => cash_account.code,
    },
    {
      title: text.statementDateLabel,
      key: 'date',
      render: (_, { statement_date }) => formatDate(statement_date),
    },
    {
      title: text.statementBalanceLabel,
      key: 'balance',
      align: 'end',
      render: (_, { statement_balance }) => formatAmount(statement_balance, minorUnit),
    },
    {
      title: text.statusLabel,
      key: 'status',
      render: (_, { status }) => (
        <Tag color={status === 'COMPLETED' ? 'success' : 'default'}>{text.status[status]}</Tag>
      ),
    },
    {
      title: text.completedByLabel,
      key: 'completed-by',
      render: (_, { completed_by }) => completed_by?.email,
    },
    {
      title: text.actionsLabel,
      key: 'actions',
      render: (_, { id, cash_account, statement_date }) => (
        <Link
          to="/cash-bank/reconciliations/$bankReconciliationId"
          params={{ bankReconciliationId: id }}
          aria-label={text.openLabel(cash_account.code, formatDate(statement_date))}
        >
          {text.open}
        </Link>
      ),
    },
  ];
}

export function BankReconciliationsPage() {
  return (
    <RequirePermission permission="bank_reconciliation.read">
      <BankReconciliationList />
    </RequirePermission>
  );
}

function BankReconciliationList() {
  const { token } = theme.useToken();
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const me = useMe();
  const query = useBankReconciliations(search);
  const options = useBankReconciliationFormOptions();
  const [starting, setStarting] = useState(false);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  if (query.isError) {
    return <Alert type="error" showIcon title={text.loadFailed} />;
  }
  if (query.data === undefined || me.data === undefined) {
    return (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  }
  const filtered = search.cash_account_id !== undefined;
  return (
    <Card
      title={<h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.title}</h1>}
      extra={
        can(me.data, 'bank_reconciliation.create') && (
          <Button
            type="primary"
            onClick={() => {
              setStarting(true);
            }}
          >
            {text.start}
          </Button>
        )
      }
    >
      <Flex align="center" gap={token.marginSM} wrap style={{ marginBottom: token.marginMD }}>
        <label htmlFor="bank-reconciliation-filter">{text.cashAccountLabel}</label>
        <Select
          id="bank-reconciliation-filter"
          allowClear
          showSearch={{ optionFilterProp: 'label' }}
          placeholder={text.allCashAccounts}
          style={{ minWidth: 280 }}
          loading={options.isPending}
          value={search.cash_account_id}
          options={(options.data?.cash_accounts ?? []).map(({ id, code, name }) => ({
            value: id,
            label: `${code} - ${name}`,
          }))}
          onChange={(cashAccountId?: string) => {
            // Another account has other pages, so the list starts from the first.
            void navigate({ search: { page: 1, cash_account_id: cashAccountId } });
          }}
        />
      </Flex>
      <Table<BankReconciliationSummary>
        rowKey="id"
        columns={columns(query.data.currency.minor_unit)}
        dataSource={query.data.items}
        loading={query.isFetching}
        locale={{ emptyText: filtered ? text.emptyFiltered : text.empty }}
        pagination={{
          current: search.page,
          pageSize: bankReconciliationPageSize,
          total: query.data.total,
          showSizeChanger: false,
          showTotal: (total) => text.total(total),
          onChange: (page) => {
            void navigate({ search: (prev) => ({ ...prev, page }) });
          },
        }}
      />
      {starting && (
        <StartBankReconciliationDialog
          onClose={() => {
            setStarting(false);
          }}
          onStarted={(id) => {
            setStarting(false);
            void navigate({
              to: '/cash-bank/reconciliations/$bankReconciliationId',
              params: { bankReconciliationId: id },
            });
          }}
        />
      )}
    </Card>
  );
}
