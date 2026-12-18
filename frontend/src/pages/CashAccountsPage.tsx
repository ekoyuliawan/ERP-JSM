import { zodResolver } from '@hookform/resolvers/zod';
import { Link, getRouteApi } from '@tanstack/react-router';
import { Alert, Checkbox, Flex, Form, Spin } from 'antd';
import { Controller, useWatch } from 'react-hook-form';

import type { MasterFieldsProps } from '../components/MasterRecordDialog';
import { type MasterRecordDeclaration, MasterRecordPage } from '../components/MasterRecordPage';
import { SelectField } from '../components/SelectField';
import { TextField } from '../components/TextField';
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
  cashAccountDefaults,
  cashAccountFields,
  cashAccountKinds,
  cashAccountSchema,
  createCashAccountRequest,
  updateCashAccountRequest,
} from '../lib/cashAccountForm';
import { refLabel } from '../lib/itemForm';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';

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
  let account;
  if (options.isError) {
    account = <Alert type="error" showIcon title={text.optionsFailed} />;
  } else if (options.data === undefined) {
    account = (
      <Flex justify="center">
        <Spin />
      </Flex>
    );
  } else {
    account = (
      <SelectField
        control={control}
        idPrefix="cash-account"
        name="account_id"
        label={text.accountLabel}
        placeholder={text.accountPlaceholder}
        extra={text.accountHelp}
        options={accountChoices(options.data, record)}
      />
    );
  }
  return (
    <>
      <TextField control={control} idPrefix="cash-account" name="name" label={text.nameLabel} />
      <SelectField
        control={control}
        idPrefix="cash-account"
        name="kind"
        label={text.kindLabel}
        options={kindOptions}
      />
      {kind === 'BANK' && (
        <>
          <TextField
            control={control}
            idPrefix="cash-account"
            name="bank_name"
            label={text.bankNameLabel}
          />
          <TextField
            control={control}
            idPrefix="cash-account"
            name="account_number"
            label={text.accountNumberLabel}
          />
          <TextField
            control={control}
            idPrefix="cash-account"
            name="account_holder"
            label={text.accountHolderLabel}
          />
        </>
      )}
      {account}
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

/** The master with its balance column written in the minor unit of the Base Currency. */
function cashAccounts(
  minorUnit: number,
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
      { title: text.codeLabel, dataIndex: 'code', key: 'code' },
      { title: text.nameLabel, dataIndex: 'name', key: 'name' },
      { title: text.kindLabel, key: 'kind', render: (_, { kind }) => text.kind[kind] },
      { title: text.bankColumn, key: 'bank', render: (_, account) => bankLineOf(account) },
      {
        title: text.accountLabel,
        key: 'account',
        render: (_, { account }) => refLabel(account),
      },
      {
        title: text.balanceColumn,
        key: 'balance',
        align: 'end',
        render: (_, { balance }) => formatAmount(balance, minorUnit),
      },
      {
        title: text.ledgerColumn,
        key: 'ledger',
        render: (_, { account }) => (
          <Link
            to="/finance/general-ledger"
            search={{ account_id: account.id }}
            aria-label={text.ledgerLink(account.code)}
          >
            {text.ledgerColumn}
          </Link>
        ),
      },
    ],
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
  return (
    <MasterRecordPage
      master={cashAccounts(query.data?.currency.minor_unit ?? 0)}
      search={search}
      onSearch={(change) => void navigate({ search: (prev) => ({ ...prev, ...change }) })}
      query={query}
    />
  );
}
