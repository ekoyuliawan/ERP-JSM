import { z } from 'zod';

import type {
  CashAccount,
  CashAccountFormOptions,
  CashAccountKind,
  CreateCashAccountRequest,
  UpdateCashAccountRequest,
} from './api/client';
import { documentText } from './documentForm';
import { documentLimits } from './documentLimits';
import { refLabel } from './messages/shared';
import { withHeld } from './masterRecords';
import { messages } from './messages';

const text = messages.cashAccounts;

export const cashAccountKinds = ['CASH', 'BANK'] as const satisfies readonly CashAccountKind[];

// The bank details are held to their rules by the check below, not as fields of the form's
// schema: on a Cash they are hidden, and must not hold back a save.
const bankName = documentText('short', text.bankNameRequired);
const accountNumber = z
  .string()
  .min(1, { error: text.accountNumberRequired })
  .regex(/^\d+$/, { error: text.accountNumberDigits })
  .max(documentLimits.accountNumber, {
    error: messages.documentForm.tooLong(documentLimits.accountNumber),
  });
const accountHolder = documentText('short', text.accountHolderRequired);

// Field names follow the API, so a server error on account_id lands on the select the User chose
// from. The bank details are asked of a Bank only; '' means nothing typed or chosen.
export const cashAccountSchema = z
  .object({
    code: documentText('short', text.codeRequired),
    name: documentText('short', text.nameRequired),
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
    const checkField = (path: string, value: string, rules: z.ZodType) => {
      const [first] = rules.safeParse(value).error?.issues ?? [];
      if (first !== undefined) issue(path, first.message);
    };
    checkField('bank_name', bank_name, bankName);
    checkField('account_number', account_number, accountNumber);
    checkField('account_holder', account_holder, accountHolder);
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

/** The Accounts the form may choose, plus the one the Cash Account holds. */
export function accountChoices(options: CashAccountFormOptions | undefined, account?: CashAccount) {
  return withHeld(options?.accounts, account?.account).map((a) => ({
    value: a.id,
    label: refLabel(a.code, a.name),
  }));
}

/** The bank and the number, which a list has room for; `bankLineOf` says in whose name too. */
export function bankNumberOf({ bank_name, account_number }: CashAccount): string {
  return bank_name === undefined || account_number === undefined
    ? ''
    : text.bankNumber(bank_name, account_number);
}

export function bankLineOf({ bank_name, account_number, account_holder }: CashAccount): string {
  return bank_name === undefined || account_number === undefined || account_holder === undefined
    ? ''
    : text.bankLine(bank_name, account_number, account_holder);
}
