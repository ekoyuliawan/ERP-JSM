import { getRouteApi } from '@tanstack/react-router';
import { Form, Select } from 'antd';

import {
  type DocumentFiltersProps,
  type DocumentListDeclaration,
  DocumentListPage,
} from '../components/DocumentListPage';
import {
  fetchCashDisbursements,
  useCashDisbursementFilterOptions,
} from '../hooks/useCashDisbursements';
import type { CashDisbursementSummary } from '../lib/api/client';
import {
  type CashDisbursementSearch,
  cashDisbursementDateRange,
} from '../lib/cashDisbursementSearch';
import { formatDate } from '../lib/dates';
import { filterChange } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { cashDisbursements } from '../lib/sourceDocuments';

const text = messages.cashDisbursements;
const { refLabel } = messages.documentForm;
const route = getRouteApi('/shell/cash-bank/disbursements');

/** The Rekening Kas/Bank filter, from the accounts a Kas Keluar may be paid from. */
function CashAccountFilter({ search, onSearch }: DocumentFiltersProps<CashDisbursementSearch>) {
  const options = useCashDisbursementFilterOptions();
  return (
    <Form.Item label={text.cashAccountLabel} htmlFor="cash-disbursement-cash-account-filter">
      <Select
        id="cash-disbursement-cash-account-filter"
        aria-label={text.cashAccountLabel}
        style={{ minWidth: 240 }}
        showSearch={{ optionFilterProp: 'label' }}
        value={search.cash_account_id}
        options={[
          { value: '', label: text.allCashAccounts },
          ...(options.data?.cash_accounts ?? []).map(({ id, code, name }) => ({
            value: id,
            label: refLabel(code, name),
          })),
        ]}
        onChange={(cashAccountId: string) => {
          onSearch(filterChange<CashDisbursementSearch>('cash_account_id', cashAccountId));
        }}
      />
    </Form.Item>
  );
}

const cashDisbursementList: DocumentListDeclaration<
  CashDisbursementSummary,
  CashDisbursementSearch
> = {
  document: cashDisbursements,
  text,
  idPrefix: 'cash-disbursement',
  fetchList: fetchCashDisbursements,
  columns: [
    {
      title: text.dateLabel,
      key: 'date',
      render: (_, disbursement) => formatDate(disbursement.document_date),
    },
    {
      title: text.cashAccountLabel,
      key: 'cash-account',
      render: (_, { cash_account }) => refLabel(cash_account.code, cash_account.name),
    },
    { title: text.payeeLabel, dataIndex: 'payee', key: 'payee' },
  ],
  amounts: [
    {
      title: text.netTotalLabel,
      key: 'net-total',
      align: 'right',
      render: (_, disbursement) =>
        formatAmount(disbursement.net_total, disbursement.currency.minor_unit),
    },
  ],
  dateRanges: [
    { ...cashDisbursementDateRange, fromLabel: text.dateFromLabel, toLabel: text.dateToLabel },
  ],
  Filters: CashAccountFilter,
};

export function CashDisbursementsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  return (
    <DocumentListPage
      list={cashDisbursementList}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
    />
  );
}
