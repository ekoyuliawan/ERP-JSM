import { z } from 'zod';

import type {
  PaymentTerm,
  PaymentTermFields,
  PaymentTermRef,
  UpdatePaymentTermRequest,
} from './api/client';
import { documentText } from './documentForm';
import { withHeld } from './masterRecords';
import { messages } from './messages';

const text = messages.paymentTerms;

/**
 * A Payment Term as the master module holds it: a master record is named by its `code`, and a
 * Payment Term is named by its (unique) name, so the name stands in as the code.
 */
export interface PaymentTermRecord extends PaymentTerm {
  code: string;
}

export function asRecord(term: PaymentTerm): PaymentTermRecord {
  return { ...term, code: term.name };
}

const wholeDays = /^\d{1,3}$/;
// A percent typed the id-ID way: below 100, up to 4 decimals after ",", and above zero.
const typedPercent = /^\d{1,2}(,\d{1,4})?$/;

// Field names follow the API except `code`, which is the name, so a server error on `name`
// lands on the input the User typed it in (see paymentTermApi). '' means no discount.
export const paymentTermSchema = z
  .object({
    code: documentText('short', text.nameRequired),
    net_days: z
      .string()
      .trim()
      .regex(wholeDays, { error: text.netInvalid })
      .refine((days) => Number(days) <= 365, { error: text.netInvalid }),
    discount_percent: z
      .string()
      .trim()
      .refine((typed) => typed === '' || (typedPercent.test(typed) && /[1-9]/.test(typed)), {
        error: text.discountPercentInvalid,
      }),
    discount_days: z
      .string()
      .trim()
      .refine((typed) => typed === '' || wholeDays.test(typed), {
        error: text.discountDaysInvalid,
      }),
    is_active: z.boolean(),
  })
  .superRefine((values, ctx) => {
    const { net_days, discount_percent, discount_days } = values;
    if (discount_percent !== '' && discount_days === '') {
      ctx.addIssue({ code: 'custom', path: ['discount_days'], message: text.discountTogether });
    }
    if (discount_days !== '' && discount_percent === '') {
      ctx.addIssue({ code: 'custom', path: ['discount_percent'], message: text.discountTogether });
    }
    if (
      discount_days !== '' &&
      wholeDays.test(discount_days) &&
      wholeDays.test(net_days) &&
      Number(discount_days) > Number(net_days)
    ) {
      ctx.addIssue({ code: 'custom', path: ['discount_days'], message: text.discountDaysInvalid });
    }
  });

export type PaymentTermValues = z.infer<typeof paymentTermSchema>;

export const paymentTermFields = [
  'code',
  'net_days',
  'discount_percent',
  'discount_days',
  'is_active',
] as const;

/** "2.500000" → "2,5": the percent as a User reads and types it. */
export function percentText(decimal: string): string {
  const [whole = '0', fraction = ''] = decimal.split('.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed === '' ? whole : `${whole},${trimmed}`;
}

export function paymentTermDefaults(term: PaymentTermRecord | undefined): PaymentTermValues {
  if (term === undefined) {
    return { code: '', net_days: '', discount_percent: '', discount_days: '', is_active: true };
  }
  return {
    code: term.name,
    net_days: String(term.net_days),
    discount_percent: term.discount_percent === undefined ? '' : percentText(term.discount_percent),
    discount_days: term.discount_days === undefined ? '' : String(term.discount_days),
    is_active: term.is_active,
  };
}

/** The fields of values that passed paymentTermSchema; no discount is left out. */
function fieldsOf(values: PaymentTermValues): PaymentTermFields {
  const fields: PaymentTermFields = { name: values.code, net_days: Number(values.net_days) };
  if (values.discount_percent !== '') {
    fields.discount_percent = values.discount_percent.replace(',', '.');
    fields.discount_days = Number(values.discount_days);
  }
  return fields;
}

export function createPaymentTermRequest(values: PaymentTermValues): PaymentTermFields {
  return fieldsOf(values);
}

export function updatePaymentTermRequest(
  values: PaymentTermValues,
): Omit<UpdatePaymentTermRequest, 'version'> {
  return { ...fieldsOf(values), is_active: values.is_active };
}

/** "Net 30", or "Tunai" for Net 0, as a list or an option names a Payment Term's due date. */
export function netText(term: Pick<PaymentTermRef, 'net_days'>): string {
  return text.net(term.net_days);
}

/** "2,5% bila lunas dalam 10 hari", or '—' for a Payment Term without a discount. */
export function discountText({ discount_percent, discount_days }: PaymentTermRef): string {
  return discount_percent === undefined || discount_days === undefined
    ? text.noDiscount
    : text.discount(percentText(discount_percent), discount_days);
}

/** What a form may choose: the active Payment Terms offered, plus the one its record holds. */
export function paymentTermChoices(
  offered: readonly PaymentTermRef[] | undefined,
  held: PaymentTermRef | undefined,
) {
  return withHeld(offered, held).map(({ id, name }) => ({ value: id, label: name }));
}
