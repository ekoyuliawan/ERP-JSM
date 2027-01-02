import { zodResolver } from '@hookform/resolvers/zod';
import { Link, getRouteApi } from '@tanstack/react-router';
import { Checkbox, Form } from 'antd';
import { useWatch } from 'react-hook-form';

import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { Amount } from '../components/Amount';
import { nameColumn } from '../components/documentColumns';
import { SelectField } from '../components/SelectField';
import { TextField } from '../components/TextField';
import { useMe } from '../hooks/useAuth';
import {
  cashAccountApi,
  useCashAccountFormOptions,
  useCashAccounts,
} from '../hooks/useCashAccounts';
import type {
  CashAccount,
  CreateCashAccountRequest,
  UpdateCashAccountRequest,
} from '../lib/api/client';
import {
  type CashAccountValues,
  accountChoices,
  bankLineOf,
  bankNumberOf,
  cashAccountDefaults,
  cashAccountFields,
  cashAccountKinds,
  cashAccountSchema,
  createCashAccountRequest,
  updateCashAccountRequest,
} from '../lib/cashAccountForm';
import { Controller } from '../lib/formController';
import { refLabel } from '../lib/messages/shared';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { can } from '../lib/permissions';

const text = messages.cashAccounts;
const route = getRouteApi('/shell/cash-bank/accounts');

const kindOptions = cashAccountKinds.map((kind) => ({ value: kind, label: text.kind[kind] }));

/** The name and kind, the bank details of a Bank, the Account, and on a change the overdraft. */
function CashAccountFields({
  form: { control },
  record,
}: MasterFieldsProps<CashAccount, CashAccountValues>) {
  const kind = useWatch({ control, name: 'kind' });
  const options = useCashAccountFormOptions();
  return (
    <>
      <TextField
        control={control}
        idPrefix="cash-account"
        name="name"
        label={text.nameLabel}
        required
      />
      <SelectField
        control={control}
        idPrefix="cash-account"
        name="kind"
        label={text.kindLabel}
        options={kindOptions}
        required
      />
      {kind === 'BANK' && (
        <>
          <TextField
            control={control}
            idPrefix="cash-account"
            name="bank_name"
            label={text.bankNameLabel}
            required
          />
          <TextField
            control={control}
            idPrefix="cash-account"
            name="account_number"
            label={text.accountNumberLabel}
            required
          />
          <TextField
            control={control}
            idPrefix="cash-account"
            name="account_holder"
            label={text.accountHolderLabel}
            required
          />
        </>
      )}
      <SelectField
        control={control}
        idPrefix="cash-account"
        name="account_id"
        label={text.accountLabel}
        placeholder={text.accountPlaceholder}
        extra={text.accountHelp}
        options={accountChoices(options.data, record)}
        source={{ query: options, failedMessage: text.optionsFailed }}
        required
      />
      {record !== undefined && (
        <Controller
          name="allow_overdraft"
          control={control}
          render={({ field }) => (
            <Form.Item extra={text.allowOverdraftHelp}>
              <Checkbox
                checked={field.value}
                onChange={(event) => {
                  field.onChange(event.target.checked);
                }}
              >
                {text.allowOverdraftLabel}
              </Checkbox>
            </Form.Item>
          )}
        />
      )}
    </>
  );
}

/**
 * The master with its balance column written in the minor unit of the Base Currency, and a way to
 * each Buku Besar for a User who may open it.
 */
function cashAccounts(
  minorUnit: number,
  readsLedger: boolean,
): MasterRecordDeclaration<
  CashAccount,
  CashAccountValues,
  CreateCashAccountRequest,
  Omit<UpdateCashAccountRequest, 'version'>
> {
  return {
    entity: 'cashAccounts',
    api: cashAccountApi,
    text,
    permissions: 'cash_account',
    idPrefix: 'cash-account',
    searchable: false,
    codeLocked: true,
    columns: [
      { key: 'kind', title: text.kindLabel, width: 'days', render: ({ kind }) => text.kind[kind] },
      // In whose name it is, mostly the company's own, is read on hover and where it is changed.
      nameColumn<CashAccount>('bank', text.bankColumn, bankNumberOf, {
        yields: 2,
        whole: bankLineOf,
      }),
      // Its code alone: an Akun of a Rekening is mostly named as the Rekening is.
      nameColumn<CashAccount>('account', text.accountLabel, ({ account }) => account.code, {
        width: 'reference',
        yields: 1,
        whole: ({ account }) => refLabel(account.code, account.name),
      }),
      {
        key: 'balance',
        title: text.balanceColumn,
        width: 'amount',
        align: 'right',
        always: true,
        words: ({ balance }) => formatAmount(balance, minorUnit),
        render: ({ balance }) => <Amount shown={formatAmount(balance, minorUnit)} />,
      },
    ],
    ...(readsLedger && {
      rowActions: ({ name, account }: CashAccount, tabIndex: number) => (
        <Link
          to="/finance/general-ledger"
          search={{ account_id: account.id }}
          aria-label={text.ledgerLink(name)}
          tabIndex={tabIndex}
        >
          {text.ledgerColumn}
        </Link>
      ),
    }),
    resolver: () => zodResolver(cashAccountSchema),
    defaults: cashAccountDefaults,
    fields: cashAccountFields,
    toCreate: createCashAccountRequest,
    toUpdate: updateCashAccountRequest,
    Fields: CashAccountFields,
  };
}

export function CashAccountsPage() {
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const query = useCashAccounts(search);
  const me = useMe();
  const readsLedger = me.data !== undefined && can(me.data, 'journal_entry.read');
  return (
    <MasterRecordPage
      master={cashAccounts(query.data?.currency.minor_unit ?? 0, readsLedger)}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={query}
    />
  );
}
