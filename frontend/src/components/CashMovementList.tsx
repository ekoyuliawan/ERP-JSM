import { Form, Select } from 'antd';
import type { ComponentType } from 'react';

import type { CashMovementFilterOptions } from '../lib/api/client';
import { type CashMovementSearch, cashMovementDateRange } from '../lib/cashMovementSearch';
import { formatDate } from '../lib/dates';
import { filterChange } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import type { CashMovementDetailText, Counterparty } from './CashMovementDetail';
import type {
  DocumentFiltersProps,
  DocumentListDeclaration,
  DocumentListText,
  DocumentSummary,
} from './DocumentListPage';

const { refLabel } = messages.documentForm;

/** What every row of a Kas Keluar or Kas Masuk list carries. */
export interface CashMovementSummary extends DocumentSummary {
  document_date: string;
  cash_account: { code: string; name: string };
  currency: { minor_unit: number };
  net_total: string;
}

/** The texts of a cash movement's list; each document's messages hold them under these names. */
export interface CashMovementListText
  extends
    DocumentListText,
    Pick<CashMovementDetailText, 'cashAccountLabel' | 'dateLabel' | 'netTotalLabel'> {
  allCashAccounts: string;
  dateFromLabel: string;
  dateToLabel: string;
}

interface CashMovementListSpec<Summary extends CashMovementSummary> {
  document: DocumentListDeclaration<Summary, CashMovementSearch>['document'];
  text: CashMovementListText;
  /** Makes the filters' ids unique on the page, e.g. "cash-receipt". */
  idPrefix: string;
  fetchList: DocumentListDeclaration<Summary, CashMovementSearch>['fetchList'];
  /** The Rekening Kas/Bank the list can be narrowed to, from the document's filter options. */
  useFilterOptions: () => { data: CashMovementFilterOptions | undefined };
  /** The column of the party the money went to or came from, under the key it has in a row. */
  counterparty: Counterparty<Summary> & { key: string };
}

interface CashAccountFilterSpec {
  text: Pick<CashMovementListText, 'cashAccountLabel' | 'allCashAccounts'>;
  idPrefix: string;
  useFilterOptions: () => { data: CashMovementFilterOptions | undefined };
}

/** The Rekening Kas/Bank filter of a cash document's list, which every such list offers alike. */
export function cashAccountFilter({
  text,
  idPrefix,
  useFilterOptions,
}: CashAccountFilterSpec): ComponentType<DocumentFiltersProps<CashMovementSearch>> {
  const filterId = `${idPrefix}-cash-account-filter`;

  return function CashAccountFilter({ search, onSearch }) {
    const options = useFilterOptions();
    return (
      <Form.Item label={text.cashAccountLabel} htmlFor={filterId}>
        <Select
          id={filterId}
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
            onSearch(filterChange<CashMovementSearch>('cash_account_id', cashAccountId));
          }}
        />
      </Form.Item>
    );
  };
}

/** The list declaration of a Kas Keluar or Kas Masuk, for the document list module. */
export function cashMovementList<Summary extends CashMovementSummary>(
  spec: CashMovementListSpec<Summary>,
): DocumentListDeclaration<Summary, CashMovementSearch> {
  const { text, idPrefix, counterparty } = spec;

  return {
    document: spec.document,
    text,
    idPrefix,
    fetchList: spec.fetchList,
    columns: [
      {
        title: text.dateLabel,
        key: 'date',
        render: (_, movement) => formatDate(movement.document_date),
      },
      {
        title: text.cashAccountLabel,
        key: 'cash-account',
        render: (_, { cash_account }) => refLabel(cash_account.code, cash_account.name),
      },
      {
        title: counterparty.label,
        key: counterparty.key,
        render: (_, movement) => counterparty.of(movement),
      },
    ],
    amounts: [
      {
        title: text.netTotalLabel,
        key: 'net-total',
        align: 'right',
        render: (_, movement) => formatAmount(movement.net_total, movement.currency.minor_unit),
      },
    ],
    dateRanges: [
      { ...cashMovementDateRange, fromLabel: text.dateFromLabel, toLabel: text.dateToLabel },
    ],
    Filters: cashAccountFilter(spec),
  };
}
