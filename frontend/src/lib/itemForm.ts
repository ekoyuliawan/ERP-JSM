import { z } from 'zod';

import type {
  AccountRef,
  CreateItemRequest,
  Item,
  ItemFormOptions,
  TaxCodeRef,
  UpdateItemRequest,
} from './api/client';
import { documentText } from './documentForm';
import { messages } from './messages';

const text = messages.items;

// One shape for both dialogs: the create dialog leaves is_active at true, and the edit dialog
// shows the code without letting it change. Field names follow the API, so a server error on
// revenue_account_id lands on the select the User chose from. '' means nothing chosen.
export const itemSchema = z.object({
  code: z.string().trim().min(1, { error: text.codeRequired }),
  name: documentText('short', text.nameRequired),
  unit: z.string().trim().min(1, { error: text.unitRequired }),
  revenue_account_id: z.string().min(1, { error: text.revenueAccountRequired }),
  default_tax_code_id: z.string(),
  is_active: z.boolean(),
});

export type ItemValues = z.infer<typeof itemSchema>;

export const newItemDefaults: ItemValues = {
  code: '',
  name: '',
  unit: '',
  revenue_account_id: '',
  default_tax_code_id: '',
  is_active: true,
};

export const itemFields = [
  'code',
  'name',
  'unit',
  'revenue_account_id',
  'default_tax_code_id',
  'is_active',
] as const;

export function itemDefaults(item: Item | undefined): ItemValues {
  if (item === undefined) {
    return newItemDefaults;
  }
  return {
    code: item.code,
    name: item.name,
    unit: item.unit,
    revenue_account_id: item.revenue_account?.id ?? '',
    default_tax_code_id: item.default_tax_code?.id ?? '',
    is_active: item.is_active,
  };
}

function fieldsOf(values: ItemValues) {
  const fields: Omit<CreateItemRequest, 'code'> = {
    name: values.name,
    unit: values.unit,
    revenue_account_id: values.revenue_account_id,
  };
  if (values.default_tax_code_id !== '') {
    fields.default_tax_code_id = values.default_tax_code_id;
  }
  return fields;
}

/** The request for values that passed itemSchema; no default Tax Code is left out. */
export function createItemRequest(values: ItemValues): CreateItemRequest {
  return { ...fieldsOf(values), code: values.code };
}

/** Everything but the code, which never changes. */
export function updateItemRequest(values: ItemValues): Omit<UpdateItemRequest, 'version'> {
  return { ...fieldsOf(values), is_active: values.is_active };
}

export function refLabel({ code, name }: AccountRef | TaxCodeRef): string {
  return `${code} - ${name}`;
}

/**
 * What the form may choose, plus what the Item already has even if it is no longer active or the
 * choices have not loaded, so an edit shows the current choice instead of a bare id.
 */
export function itemChoices(options: ItemFormOptions | undefined, item?: Item) {
  const withCurrent = <Ref extends AccountRef | TaxCodeRef>(refs: Ref[], current?: Ref) =>
    current === undefined || refs.some(({ id }) => id === current.id) ? refs : [...refs, current];
  const toOption = (ref: AccountRef | TaxCodeRef) => ({ value: ref.id, label: refLabel(ref) });
  return {
    revenueAccounts: withCurrent(options?.revenue_accounts ?? [], item?.revenue_account).map(
      toOption,
    ),
    taxCodes: withCurrent(options?.tax_codes ?? [], item?.default_tax_code).map(toOption),
  };
}
