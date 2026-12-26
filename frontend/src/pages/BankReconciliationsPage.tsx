import { Link, getRouteApi } from '@tanstack/react-router';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { Button, Form, Table, type TableColumnsType } from 'antd';
import { useState } from 'react';

import { BankReconciliationStatusLabel } from '../components/BankReconciliationStatusLabel';
import { FilterRow } from '../components/FilterRow';
import { Forbidden } from '../components/Forbidden';
import { ListContent } from '../components/ListContent';
import { tableContent } from '../components/LoadOutline';
import { NoData, Page } from '../components/Page';
import { codeClass, nameClass, pageTableLook, wholeClass } from '../components/pageTable';
import { RequirePermission } from '../components/RequirePermission';
import { ResultAnnouncement } from '../components/ResultAnnouncement';
import { StartBankReconciliationDialog } from '../components/StartBankReconciliationDialog';
import { useMe } from '../hooks/useAuth';
import {
  useBankReconciliationFormOptions,
  useBankReconciliations,
} from '../hooks/useBankReconciliations';
import type { BankReconciliationSummary } from '../lib/api/client';
import { PermissionDeniedError } from '../lib/api/errors';
import { bankReconciliationPageSize, cashAccountOptions } from '../lib/bankReconciliation';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';
import { SelectInput } from '../components/SelectInput';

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
      className: wholeClass,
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
      render: (_, { status }) => <BankReconciliationStatusLabel status={status} />,
    },
    {
      title: text.completedByLabel,
      key: 'completed-by',
      render: (_, { completed_by }) => <div className={nameClass}>{completed_by?.name}</div>,
    },
    {
      title: text.actionsLabel,
      key: 'actions',
      render: (_, { id, cash_account, statement_date }) => (
        <Link
          className={codeClass}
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
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const me = useMe();
  const query = useBankReconciliations(search);
  const options = useBankReconciliationFormOptions();
  const [starting, setStarting] = useState(false);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }
  const filtered = search.cash_account_id !== undefined;
  const minorUnit = query.data?.currency.minor_unit ?? 0;
  const emptyText = filtered ? text.emptyFiltered : text.empty;
  return (
    <Page
      title={text.title}
      actions={
        can(me.data, 'bank_reconciliation.create') && (
          <Button
            type="primary"
            icon={<PlusIcon aria-hidden />}
            onClick={() => {
              setStarting(true);
            }}
          >
            {text.start}
          </Button>
        )
      }
    >
      <FilterRow>
        <Form.Item label={text.cashAccountLabel} htmlFor="bank-reconciliation-filter">
          <SelectInput
            id="bank-reconciliation-filter"
            aria-label={text.cashAccountLabel}
            allowClear
            showSearch={{ optionFilterProp: 'label' }}
            placeholder={text.allCashAccounts}
            style={{ minWidth: 280 }}
            loading={options.isPending}
            value={search.cash_account_id}
            options={cashAccountOptions(options.data?.cash_accounts ?? [])}
            onChange={(cashAccountId?: string) => {
              // Another account has other pages, so the list starts from the first.
              void navigate({ search: { page: 1, cash_account_id: cashAccountId } });
            }}
          />
        </Form.Item>
      </FilterRow>
      <ListContent message={text.loadFailed} query={query}>
        {(shown) => (
          <Table<BankReconciliationSummary>
            {...tableContent(shown, <NoData filtered={filtered}>{emptyText}</NoData>)}
            rowKey="id"
            columns={columns(minorUnit)}
            scroll={{ x: 'max-content' }}
            {...pageTableLook}
            pagination={{
              current: search.page,
              pageSize: bankReconciliationPageSize,
              total: query.data?.total ?? 0,
              showSizeChanger: false,
              showTotal: (total) => text.total(total),
              onChange: (page) => {
                void navigate({ search: (prev) => ({ ...prev, page }) });
              },
            }}
          />
        )}
      </ListContent>
      <ResultAnnouncement query={query} total={text.total} empty={emptyText} />
      {starting && (
        <StartBankReconciliationDialog
          onClose={() => {
            setStarting(false);
          }}
          onStarted={(id) => {
            void navigate({
              to: '/cash-bank/reconciliations/$bankReconciliationId',
              params: { bankReconciliationId: id },
              ignoreBlocker: true,
            });
          }}
        />
      )}
    </Page>
  );
}
