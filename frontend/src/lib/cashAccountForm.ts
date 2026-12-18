import { z } from 'zod';

import type {
  AccountRef,
  CashAccount,
  CashAccountFormOptions,
  CashAccountKind,
  CreateCashAccountRequest,
  UpdateCashAccountRequest,
} from './api/client';
import { messages } from './messages';

const text = messages.cashAccounts;

export const cashAccountKinds = ['CASH', 'BANK'] as const satisfies readonly CashAccountKind[];

// Field names follow the API, so a server error on account_id lands on the select the User chose
// from. The bank details are asked of a Bank only; '' means nothing typed or chosen.
export const cashAccountSchema = z
  .object({
    code: z.string().trim().min(1, { error: text.codeRequired }),
    name: z.string().trim().min(1, { error: text.nameRequired }),
    kind: z.enum(cashAccountKinds),
    bank_name: z.string().trim(),
    account_number: z.string().trim(),
    account_holder: z.string().trim(),
    account_id: z.string().min(1, { error: text.accountRequired }),
    allow_overdraft: z.boolean(),
    is_active: z.boolean(),
  })
  .check((context) => {
    const { kind, bank_name, account_number, account_holder } = context.value;
    if (kind !== 'BANK') {
      return;
    }
    const issue = (path: string, message: string) => {
      context.issues.push({ code: 'custom', input: context.value, path: [path], message });
    };
    if (bank_name === '') issue('bank_name', text.bankNameRequired);
    if (account_number === '') {
      issue('account_number', text.accountNumberRequired);
    } else if (!/^\d+$/.test(account_number)) {
      issue('account_number', text.accountNumberDigits);
    }
    if (account_holder === '') issue('account_holder', text.accountHolderRequired);
  });

export type CashAccountValues = z.infer<typeof cashAccountSchema>;

export const cashAccountFields = [
  'code',
  'name',
  'kind',
  'bank_name',
  'account_number',
  'account_holder',
  'account_id',
  'allow_overdraft',
  'is_active',
] as const;

export function cashAccountDefaults(account: CashAccount | undefined): CashAccountValues {
  if (account === undefined) {
    return {
      code: '',
      name: '',
      kind: 'CASH',
      bank_name: '',
      account_number: '',
      account_holder: '',
      account_id: '',
      allow_overdraft: false,
      is_active: true,
    };
  }
  return {
    code: account.code,
    name: account.name,
    kind: account.kind,
    bank_name: account.bank_name ?? '',
    account_number: account.account_number ?? '',
    account_holder: account.account_holder ?? '',
    account_id: account.account.id,
    allow_overdraft: account.allow_overdraft,
    is_active: account.is_active,
  };
}

/** The bank details of a Bank; a Cash has none, and the server refuses any sent for it. */
function bankDetailsOf(values: CashAccountValues) {
  return values.kind === 'BANK'
    ? {
        bank_name: values.bank_name,
        account_number: values.account_number,
        account_holder: values.account_holder,
      }
    : {};
}

/** The request for values that passed cashAccountSchema. Overdraft is not part of a new one. */
export function createCashAccountRequest(values: CashAccountValues): CreateCashAccountRequest {
  return {
    code: values.code,
    name: values.name,
    kind: values.kind,
    account_id: values.account_id,
    ...bankDetailsOf(values),
  };
}

/** Everything but the code, which never changes. */
export function updateCashAccountRequest(
  values: CashAccountValues,
): Omit<UpdateCashAccountRequest, 'version'> {
  return {
    name: values.name,
    kind: values.kind,
    account_id: values.account_id,
    allow_overdraft: values.allow_overdraft,
    is_active: values.is_active,
    ...bankDetailsOf(values),
  };
}

export function accountLabel({ code, name }: AccountRef): string {
  return `${code} - ${name}`;
}

/**
 * The Accounts the form may choose, plus the one the Cash Account has even if it is no longer on
 * offer, so an edit shows the current choice instead of a bare id.
 */
export function accountChoices(options: CashAccountFormOptions, account?: CashAccount) {
  const current = account?.account;
  const accounts =
    current === undefined || options.accounts.some(({ id }) => id === current.id)
      ? options.accounts
      : [...options.accounts, current];
  return accounts.map((a) => ({ value: a.id, label: accountLabel(a) }));
}

export function bankLineOf({ bank_name, account_number, account_holder }: CashAccount): string {
  return bank_name === undefined || account_number === undefined || account_holder === undefined
    ? ''
    : text.bankLine(bank_name, account_number, account_holder);
}
