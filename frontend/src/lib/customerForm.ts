import { z } from 'zod';

import type {
  CreateCustomerRequest,
  Customer,
  CustomerFormOptions,
  PaymentTermRef,
  UpdateCustomerRequest,
} from './api/client';
import { documentText } from './documentForm';
import { messages } from './messages';

const text = messages.customers;

// One shape for both dialogs: the create dialog leaves is_active at true, and the edit dialog
// shows the code without letting it change. Field names follow the API, so a server error on
// nitku lands on the field the User typed.
export const customerSchema = z
  .object({
    code: z.string().trim().min(1, { error: text.codeRequired }),
    name: documentText('short', text.nameRequired),
    npwp: z
      .string()
      .trim()
      .regex(/^(\d{16})?$/, { error: text.npwpInvalid }),
    nitku: z
      .string()
      .trim()
      .regex(/^(\d{22})?$/, { error: text.nitkuInvalid }),
    billing_address: documentText('long', text.billingAddressRequired),
    payment_term_id: z.string().min(1, { error: text.paymentTermRequired }),
    withholds_pph23: z.boolean(),
    is_active: z.boolean(),
  })
  // A NITKU is the NPWP followed by six digits for the place of business.
  .refine(({ npwp, nitku }) => nitku === '' || npwp !== '', {
    error: text.nitkuWithoutNpwp,
    path: ['nitku'],
  })
  .refine(({ npwp, nitku }) => nitku === '' || npwp === '' || nitku.startsWith(npwp), {
    error: text.nitkuOtherNpwp,
    path: ['nitku'],
  });

export type CustomerValues = z.infer<typeof customerSchema>;

export const newCustomerDefaults: CustomerValues = {
  code: '',
  name: '',
  npwp: '',
  nitku: '',
  billing_address: '',
  payment_term_id: '',
  withholds_pph23: false,
  is_active: true,
};

export const customerFields = [
  'code',
  'name',
  'npwp',
  'nitku',
  'billing_address',
  'payment_term_id',
  'withholds_pph23',
  'is_active',
] as const;

export function customerDefaults(customer: Customer | undefined): CustomerValues {
  if (customer === undefined) {
    return newCustomerDefaults;
  }
  return {
    code: customer.code,
    name: customer.name,
    npwp: customer.npwp ?? '',
    nitku: customer.nitku ?? '',
    billing_address: customer.billing_address,
    payment_term_id: customer.payment_term.id,
    withholds_pph23: customer.withholds_pph23,
    is_active: customer.is_active,
  };
}

function fieldsOf(values: CustomerValues) {
  return {
    name: values.name,
    npwp: values.npwp,
    nitku: values.nitku,
    billing_address: values.billing_address,
    payment_term_id: values.payment_term_id,
    withholds_pph23: values.withholds_pph23,
  };
}

/** The request for values that passed customerSchema; a blank NPWP or NITKU means none. */
export function createCustomerRequest(values: CustomerValues): CreateCustomerRequest {
  return { ...fieldsOf(values), code: values.code };
}

/** Everything but the code, which never changes. */
export function updateCustomerRequest(
  values: CustomerValues,
): Omit<UpdateCustomerRequest, 'version'> {
  return { ...fieldsOf(values), is_active: values.is_active };
}

/**
 * What the form may choose: the active Payment Terms, plus the one the Customer holds even if it
 * was deactivated since, or the choices have not loaded.
 */
export function paymentTermChoices(options: CustomerFormOptions | undefined, customer?: Customer) {
  const offered = options?.payment_terms ?? [];
  const held = customer?.payment_term;
  const terms: PaymentTermRef[] =
    held === undefined || offered.some(({ id }) => id === held.id) ? offered : [...offered, held];
  return terms.map(({ id, name }) => ({ value: id, label: name }));
}
