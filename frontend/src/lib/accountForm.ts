import { z } from 'zod';

import type {
  Account,
  AccountTreeNode,
  AccountType,
  CreateAccountRequest,
  UpdateAccountRequest,
} from './api/client';
import { messages } from './messages';

const text = messages.accounts;

export const accountTypes = [
  'ASSET',
  'LIABILITY',
  'EQUITY',
  'REVENUE',
  'EXPENSE',
] as const satisfies readonly AccountType[];

export const accountFormSchema = z.object({
  code: z.string().trim().min(1, { error: text.codeRequired }),
  name: z.string().trim().min(1, { error: text.nameRequired }),
  account_type: z.enum(accountTypes, { error: text.typeRequired }),
  is_postable: z.boolean(),
  // '' stands for "no parent": the Account is a root.
  parent_id: z.string(),
  is_active: z.boolean(),
  is_cost_center_required: z.boolean(),
});

export type AccountFormValues = z.infer<typeof accountFormSchema>;

/** Fields the form has an input for; server errors on any other field are shown above it. */
export const accountFormFields = [
  'code',
  'name',
  'account_type',
  'is_postable',
  'parent_id',
  'is_active',
  'is_cost_center_required',
] as const satisfies readonly (keyof AccountFormValues)[];

export function newAccountValues(): Partial<AccountFormValues> {
  return {
    code: '',
    name: '',
    is_postable: true,
    parent_id: '',
    is_active: true,
    is_cost_center_required: false,
  };
}

export function accountValues(account: Account): AccountFormValues {
  return {
    code: account.code,
    name: account.name,
    account_type: account.account_type,
    is_postable: account.is_postable,
    parent_id: account.parent_id ?? '',
    is_active: account.is_active,
    is_cost_center_required: account.is_cost_center_required,
  };
}

function parentOf(values: AccountFormValues): { parent_id?: string } {
  return values.parent_id === '' ? {} : { parent_id: values.parent_id };
}

// The Project dimension cannot be switched on until Projects exist, so a new Account never
// asks for it.
export function toCreateRequest(values: AccountFormValues): CreateAccountRequest {
  return {
    code: values.code,
    name: values.name,
    account_type: values.account_type,
    is_postable: values.is_postable,
    ...parentOf(values),
    is_cost_center_required: values.is_cost_center_required,
    is_project_required: false,
  };
}

export function toUpdateRequest(values: AccountFormValues, account: Account): UpdateAccountRequest {
  return {
    code: values.code,
    name: values.name,
    account_type: values.account_type,
    is_postable: values.is_postable,
    ...parentOf(values),
    is_active: values.is_active,
    is_cost_center_required: values.is_cost_center_required,
    is_project_required: account.is_project_required,
    version: account.version,
  };
}

export interface ParentOption {
  value: string;
  label: string;
}

/**
 * Headers an Account may hang under: active headers other than the Account itself, plus
 * its current parent so an existing placement always shows.
 */
export function parentOptions(nodes: AccountTreeNode[], editing?: Account): ParentOption[] {
  const options: ParentOption[] = [];
  const visit = (node: AccountTreeNode) => {
    const { account } = node;
    const eligible = !account.is_postable && account.is_active && account.id !== editing?.id;
    if (eligible || account.id === editing?.parent_id) {
      options.push({ value: account.id, label: `${account.code} · ${account.name}` });
    }
    node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return options;
}
