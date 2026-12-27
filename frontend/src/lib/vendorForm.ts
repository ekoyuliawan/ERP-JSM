import { z } from 'zod';

import type { CreateVendorRequest, UpdateVendorRequest, Vendor, VendorType } from './api/client';
import { documentText } from './documentForm';
import { documentLimits } from './documentLimits';
import { messages } from './messages';
import { taxIdentityShape, withNitkuRules } from './taxIdentity';

const text = messages.vendors;

export const vendorTypes = [
  'COMPANY',
  'INDIVIDUAL',
  'GOVERNMENT',
] as const satisfies readonly VendorType[];

// Field names follow the API, so a server error on bank_name lands on the field the User typed.
export const vendorSchema = withNitkuRules(
  z.object({
    code: z.string().trim().min(1, { error: text.codeRequired }),
    name: documentText('short', text.nameRequired),
    // '' is a Jenis not chosen yet.
    vendor_type: z.enum(['', ...vendorTypes]).refine((type) => type !== '', {
      error: text.typeRequired,
    }),
    ...taxIdentityShape(text),
    is_pkp: z.boolean(),
    address: documentText('long'),
    payment_term_id: z.string().min(1, { error: text.paymentTermRequired }),
    bank_name: documentText('short'),
    bank_account_number: z
      .string()
      .trim()
      .regex(/^\d*$/, { error: text.accountNumberDigits })
      .max(documentLimits.accountNumber, {
        error: messages.documentForm.tooLong(documentLimits.accountNumber),
      }),
    bank_account_holder: documentText('short'),
    is_active: z.boolean(),
  }),
  text,
)
  .refine(({ is_pkp, npwp }) => !is_pkp || npwp !== '', {
    error: text.pkpWithoutNpwp,
    path: ['is_pkp'],
  })
  // The bank account is all three fields, or none.
  .check((context) => {
    const fields = ['bank_name', 'bank_account_number', 'bank_account_holder'] as const;
    if (fields.every((field) => context.value[field] === '')) {
      return;
    }
    for (const field of fields) {
      if (context.value[field] === '') {
        context.issues.push({
          code: 'custom',
          input: context.value,
          path: [field],
          message: text.bankIncomplete,
        });
      }
    }
  });

export type VendorValues = z.input<typeof vendorSchema>;

export const vendorFields = [
  'code',
  'name',
  'vendor_type',
  'npwp',
  'nitku',
  'is_pkp',
  'address',
  'payment_term_id',
  'bank_name',
  'bank_account_number',
  'bank_account_holder',
  'is_active',
] as const;

const newVendorDefaults: VendorValues = {
  code: '',
  name: '',
  vendor_type: '',
  npwp: '',
  nitku: '',
  is_pkp: false,
  address: '',
  payment_term_id: '',
  bank_name: '',
  bank_account_number: '',
  bank_account_holder: '',
  is_active: true,
};

export function vendorDefaults(vendor: Vendor | undefined): VendorValues {
  if (vendor === undefined) {
    return newVendorDefaults;
  }
  return {
    code: vendor.code,
    name: vendor.name,
    vendor_type: vendor.vendor_type,
    npwp: vendor.npwp ?? '',
    nitku: vendor.nitku ?? '',
    is_pkp: vendor.is_pkp,
    address: vendor.address ?? '',
    payment_term_id: vendor.payment_term.id,
    bank_name: vendor.bank_name ?? '',
    bank_account_number: vendor.bank_account_number ?? '',
    bank_account_holder: vendor.bank_account_holder ?? '',
    is_active: vendor.is_active,
  };
}

function fieldsOf(values: VendorValues) {
  // vendorSchema holds a chosen Jenis back from a save.
  const vendor_type = z.enum(vendorTypes).parse(values.vendor_type);
  return {
    name: values.name,
    vendor_type,
    npwp: values.npwp,
    nitku: values.nitku,
    is_pkp: values.is_pkp,
    address: values.address,
    payment_term_id: values.payment_term_id,
    bank_name: values.bank_name,
    bank_account_number: values.bank_account_number,
    bank_account_holder: values.bank_account_holder,
  };
}

/** The request for values that passed vendorSchema; a blank text means none. */
export function createVendorRequest(values: VendorValues): CreateVendorRequest {
  return { ...fieldsOf(values), code: values.code };
}

/** Everything but the code, which never changes. */
export function updateVendorRequest(values: VendorValues): Omit<UpdateVendorRequest, 'version'> {
  return { ...fieldsOf(values), is_active: values.is_active };
}
