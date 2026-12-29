import { z } from 'zod';

import type { CreateCustomerRequest, Customer, UpdateCustomerRequest } from './api/client';
import { documentText } from './documentForm';
import { messages } from './messages';
import { taxIdentityShape, withNitkuRules } from './taxIdentity';

const text = messages.customers;

// One shape for both dialogs: the create dialog leaves is_active at true, and the edit dialog
// shows the code without letting it change. Field names follow the API, so a server error on
// nitku lands on the field the User typed.
export const customerSchema = withNitkuRules(
  z.object({
    code: z.string().trim().min(1, { error: text.codeRequired }),
    name: documentText('short', text.nameRequired),
    ...taxIdentityShape(text),
    billing_address: documentText('long', text.billingAddressRequired),
    payment_term_id: z.string().min(1, { error: text.paymentTermRequired }),
    withholds_pph23: z.boolean(),
    vat_collector: z.enum(['NONE', 'GOVERNMENT', 'OTHER']),
    is_active: z.boolean(),
  }),
  text,
);

export type CustomerValues = z.infer<typeof customerSchema>;

export const newCustomerDefaults: CustomerValues = {
  code: '',
  name: '',
  npwp: '',
  nitku: '',
  billing_address: '',
  payment_term_id: '',
  withholds_pph23: false,
  vat_collector: 'NONE',
  is_active: true,
};

export const customerFields = [
  'code',
  'name',
  'npwp',
  'nitku',
  'billing_address',
  'is_active',
  'payment_term_id',
  'withholds_pph23',
  'vat_collector',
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
    vat_collector: customer.vat_collector,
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
    vat_collector: values.vat_collector,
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
