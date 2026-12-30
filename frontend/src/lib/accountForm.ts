import { z } from 'zod';

import type {
  Account,
  AccountTreeNode,
  AccountType,
  CreateAccountRequest,
  ReportLine,
  ReportLineCode,
  UpdateAccountRequest,
} from './api/client';
import { documentText } from './documentForm';
import { messages } from './messages';
import { refLabel } from './messages/shared';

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
  name: documentText('short', text.nameRequired),
  account_type: z.enum(accountTypes, { error: text.typeRequired }),
  is_postable: z.boolean(),
  // '' stands for "no parent": the Account is a root.
  parent_id: z.string(),
  is_active: z.boolean(),
  is_cost_center_required: z.boolean(),
  // '' stands for "no Report Line": an Akun Header, or an Akun Detail not mapped yet.
  report_line: z.string(),
});

export type AccountFormValues = z.infer<typeof accountFormSchema>;

/** An Akun Detail from before Report Lines existed may be saved still unmapped. */
export function mayStayUnmapped(editing: Account | undefined): boolean {
  return editing !== undefined && editing.is_postable && editing.report_line === undefined;
}

/**
 * The form's rules for a new Account (editing undefined) or a change to one: an Akun
 * Detail needs a Report Line, unless it is one that never had any.
 */
export function accountFormSchemaFor(editing: Account | undefined) {
  return accountFormSchema.superRefine((values, ctx) => {
    if (values.is_postable && values.report_line === '' && !mayStayUnmapped(editing)) {
      ctx.addIssue({ code: 'custom', path: ['report_line'], message: text.reportLineRequired });
    }
  });
}

/**
 * Fields the form has an input for, in the order on screen; server errors on any other field
 * are shown above it.
 */
export const accountFormFields = [
  'code',
  'name',
  'account_type',
  'is_postable',
  'report_line',
  'parent_id',
  'is_cost_center_required',
  'is_active',
] as const satisfies readonly (keyof AccountFormValues)[];

export function newAccountValues(): Partial<AccountFormValues> {
  const values: Partial<AccountFormValues> = {
    code: '',
    name: '',
    is_postable: true,
    parent_id: '',
    is_active: true,
    is_cost_center_required: false,
    report_line: '',
  };
  // No type is chosen yet, but its key has to be there: the radio group adds it, and a key the
  // starting values lack counts as a change. Object.assign, as an optional key takes no undefined.
  Object.assign(values, { account_type: undefined });
  return values;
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
    report_line: account.report_line ?? '',
  };
}

function parentOf(values: AccountFormValues): { parent_id?: string } {
  return values.parent_id === '' ? {} : { parent_id: values.parent_id };
}

export function findReportLine(
  catalog: readonly ReportLine[],
  code: string | undefined,
): ReportLine | undefined {
  return catalog.find((line) => line.code === code);
}

// Only an Akun Detail has a Report Line; a header never sends one.
function reportLinePayload(
  values: AccountFormValues,
  catalog: readonly ReportLine[],
): { report_line?: ReportLineCode } {
  const line = findReportLine(catalog, values.report_line);
  return values.is_postable && line !== undefined ? { report_line: line.code } : {};
}

// Kept in catalog order, which is the order the statements show them in.
export function reportLineOptions(catalog: readonly ReportLine[], type: AccountType | undefined) {
  return catalog
    .filter(({ account_type }) => account_type === type)
    .map(({ code, label }) => ({ value: code, label }));
}

// The Project dimension cannot be switched on until Projects exist, so a new Account never
// asks for it.
export function toCreateRequest(
  values: AccountFormValues,
  catalog: readonly ReportLine[],
): CreateAccountRequest {
  return {
    code: values.code,
    name: values.name,
    account_type: values.account_type,
    is_postable: values.is_postable,
    ...parentOf(values),
    is_cost_center_required: values.is_cost_center_required,
    is_project_required: false,
    ...reportLinePayload(values, catalog),
  };
}

export function toUpdateRequest(
  values: AccountFormValues,
  account: Account,
  catalog: readonly ReportLine[],
): Omit<UpdateAccountRequest, 'version'> {
  return {
    code: values.code,
    name: values.name,
    account_type: values.account_type,
    is_postable: values.is_postable,
    ...parentOf(values),
    is_active: values.is_active,
    is_cost_center_required: values.is_cost_center_required,
    is_project_required: account.is_project_required,
    ...reportLinePayload(values, catalog),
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
      options.push({ value: account.id, label: refLabel(account.code, account.name) });
    }
    node.children.forEach(visit);
  };
  nodes.forEach(visit);
  return options;
}
