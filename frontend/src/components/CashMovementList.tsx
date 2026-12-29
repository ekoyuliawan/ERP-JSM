import type { CashMovementFilterOptions } from '../lib/api/client';
import { type CashMovementSearch, cashMovementDateRange } from '../lib/cashMovementSearch';
import type { TextFilter } from '../lib/documentSearch';
import type { CashMovementDetailText, Counterparty } from './CashMovementDetail';
import type { DocumentListDeclaration, DocumentSummary } from './DocumentListPage';
import { amountColumn, dateColumn, nameColumn, refColumn } from './documentColumns';
import type { ListText } from './ListPage';
import type { RefFilter } from './ChoiceFilter';

/** What every row of a Kas Keluar or Kas Masuk list carries. */
export interface CashMovementSummary extends DocumentSummary {
  document_date: string;
  cash_account: { code: string; name: string };
  net_total: string;
}

/** The texts of a cash movement's list; each document's messages hold them under these names. */
export interface CashMovementListText
  extends
    ListText,
    Pick<CashMovementDetailText, 'cashAccountLabel' | 'dateLabel' | 'netTotalLabel'> {
  allCashAccounts: string;
  /** One of its documents, said after a count. */
  noun: string;
  /** Says how many posted documents the sum at the foot is of. */
  posted: (count: number) => string;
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
export function useCashAccountFilter({
  text,
  idPrefix,
  useFilterOptions,
}: CashAccountFilterSpec): readonly RefFilter<TextFilter<CashMovementSearch>>[] {
  const options = useFilterOptions();
  return [
    {
      id: `${idPrefix}-cash-account-filter`,
      label: text.cashAccountLabel,
      all: text.allCashAccounts,
      field: 'cash_account_id',
      choices: options.data?.cash_accounts,
    },
  ];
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
    longCode: true,
    columns: [
      nameColumn(counterparty.key, counterparty.label, counterparty.of, {
        always: true,
        sortKey: 'counterparty',
      }),
      dateColumn('date', text.dateLabel, (movement) => movement.document_date, {
        sortKey: 'date',
        sortsDownFirst: true,
      }),
      refColumn('cash-account', text.cashAccountLabel, ({ cash_account }) => cash_account),
    ],
    amounts: [
      amountColumn('net-total', text.netTotalLabel, (movement) => movement.net_total, {
        always: true,
        sortKey: 'total',
        sortsDownFirst: true,
      }),
    ],
    dateRanges: [
      {
        ...cashMovementDateRange,
        label: text.dateLabel,
        fromLabel: text.dateFromLabel,
        toLabel: text.dateToLabel,
      },
    ],
    useRefFilters: () => useCashAccountFilter(spec),
    worklist: { posted: text.posted, submittedOnly: true, totalKey: 'net-total' },
  };
}
