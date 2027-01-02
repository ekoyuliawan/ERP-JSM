import { getRouteApi } from '@tanstack/react-router';
import { FunnelIcon } from '@phosphor-icons/react/dist/csr/Funnel';
import { PlusIcon } from '@phosphor-icons/react/dist/csr/Plus';
import { TrayIcon } from '@phosphor-icons/react/dist/csr/Tray';
import { Button, Form } from 'antd';
import { useState } from 'react';

import { BankReconciliationStatusLabel } from '../components/BankReconciliationStatusLabel';
import { Amount } from '../components/Amount';
import { CenteredNotice } from '../components/CenteredNotice';
import { CutText } from '../components/CutText';
import { type ListColumn, nameColumn } from '../components/documentColumns';
import { FilterBar } from '../components/FilterBar';
import { FilterRow } from '../components/FilterRow';
import { Forbidden } from '../components/Forbidden';
import { ListFoot } from '../components/ListFoot';
import { ListTable, RowLink } from '../components/ListTable';
import { LoadedContent } from '../components/LoadedContent';
import { Page } from '../components/Page';
import { PastEndNotice } from '../components/PastEndNotice';
import { RequirePermission } from '../components/RequirePermission';
import { ResultAnnouncement } from '../components/ResultAnnouncement';
import { StartBankReconciliationDialog } from '../components/StartBankReconciliationDialog';
import { useFittedColumns } from '../hooks/useFittedColumns';
import { useScrollbarRoom } from '../hooks/useScrollbarRoom';
import { usePageHelp } from '../hooks/useScreenShortcuts';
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
import { listRows } from '../lib/queryState';
import { SelectInput } from '../components/SelectInput';
import { accountPopupWidth } from '../theme';

const text = messages.bankReconciliations;
const route = getRouteApi('/shell/cash-bank/reconciliations');

function columns(minorUnit: number): ListColumn<BankReconciliationSummary>[] {
  return [
    {
      key: 'cash-account',
      title: text.cashAccountLabel,
      width: 'name',
      words: ({ cash_account }) => cash_account.name,
      weight: 'strong',
      render: ({ id, cash_account, statement_date }) => (
        <RowLink
          id={id}
          to={detail({ id })}
          label={text.openLabel(cash_account.name, formatDate(statement_date))}
        >
          <CutText whole={messages.documentForm.refLabel(cash_account.code, cash_account.name)}>
            {cash_account.name}
          </CutText>
        </RowLink>
      ),
    },
    {
      key: 'date',
      title: text.statementDateLabel,
      width: 'moment',
      render: ({ statement_date }) => formatDate(statement_date),
    },
    {
      key: 'balance',
      title: text.statementBalanceLabel,
      width: 'amount',
      align: 'right',
      words: ({ statement_balance }) => formatAmount(statement_balance, minorUnit),
      render: ({ statement_balance }) => (
        <Amount shown={formatAmount(statement_balance, minorUnit)} />
      ),
    },
    {
      key: 'status',
      title: text.statusLabel,
      width: 'status',
      words: ({ status }) => text.status[status],
      weight: 'medium',
      mark: true,
      lends: true,
      render: ({ status }) => <BankReconciliationStatusLabel status={status} />,
    },
    nameColumn('completed-by', text.completedByLabel, ({ completed_by }) => completed_by?.name),
  ];
}

const detail = ({ id }: { id: string }) =>
  ({
    to: '/cash-bank/reconciliations/$bankReconciliationId',
    params: { bankReconciliationId: id },
  }) as const;

const never = () => false;

export function BankReconciliationsPage() {
  return (
    <RequirePermission permission="bank_reconciliation.read">
      <BankReconciliationList />
    </RequirePermission>
  );
}

function BankReconciliationList() {
  usePageHelp(messages.help.reconciliations);
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const me = useMe();
  const query = useBankReconciliations(search);
  const options = useBankReconciliationFormOptions();
  const [starting, setStarting] = useState(false);
  const minorUnit = query.data?.currency.minor_unit ?? 0;
  const [boxRef, , boxWidth] = useScrollbarRoom();
  const fittedColumns = useFittedColumns(columns(minorUnit), listRows(query), { boxWidth });

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  // RequirePermission shows the page only once me has loaded.
  if (me.data === undefined) {
    return null;
  }
  const filtered = search.cash_account_id !== undefined;
  const emptyText = filtered ? text.emptyFiltered : text.empty;
  const chosen = options.data?.cash_accounts.find(({ id }) => id === search.cash_account_id);
  return (
    <Page
      fill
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
      <FilterBar
        choices={[
          chosen &&
            messages.documentList.filterValue(
              text.cashAccountLabel,
              messages.documentForm.refLabel(chosen.code, chosen.name),
            ),
        ]}
      >
        <FilterRow flush>
          <Form.Item label={text.cashAccountLabel} htmlFor="bank-reconciliation-filter">
            <SelectInput
              id="bank-reconciliation-filter"
              aria-label={text.cashAccountLabel}
              popupMatchSelectWidth={accountPopupWidth}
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
      </FilterBar>
      <LoadedContent fill message={text.loadFailed} query={query}>
        {(loading) => {
          const rows = listRows(query);
          if (rows?.length === 0 && !loading) {
            const total = query.data?.total ?? 0;
            if (total > 0) {
              return (
                <PastEndNotice
                  onLastPage={() => {
                    const page = Math.ceil(total / bankReconciliationPageSize);
                    void navigate({ search: (prev) => ({ ...prev, page }) });
                  }}
                />
              );
            }
            return (
              <CenteredNotice Icon={filtered ? FunnelIcon : TrayIcon}>{emptyText}</CenteredNotice>
            );
          }
          return (
            <>
              <ListTable
                label={text.title}
                rows={rows}
                loading={loading}
                columns={fittedColumns}
                boxRef={boxRef}
                rowHeight="medium"
                detail={detail}
                muted={never}
              />
              {(query.data?.total ?? 0) > 0 && (
                <ListFoot
                  page={search.page}
                  pageSize={bankReconciliationPageSize}
                  total={query.data?.total ?? 0}
                  totalText={text.total}
                  onPage={(page) => {
                    void navigate({ search: (prev) => ({ ...prev, page }) });
                  }}
                />
              )}
            </>
          );
        }}
      </LoadedContent>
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
