import { z } from 'zod';

import type {
  Currency,
  CustomerDeposit,
  CustomerDepositFormOptions,
  CustomerDepositInput,
} from './api/client';
import { requiredDate } from './dates';
import { documentText, positiveAmount } from './documentForm';
import { messages } from './messages';
import { formatAmount, parseAmount } from './money';
import { invoiceDueDate } from './salesInvoiceForm';

const text = messages.customerDeposits;

/** A Uang Muka Pelanggan as the form holds it: the header of an invoice and one value (ADR 0023). */
export interface CustomerDepositValues {
  customer_id: string;
  invoice_date: string;
  customer_reference: string;
  notes: string;
  description: string;
  amount: string;
  tax_code_id: string;
}

/** The draft rules the server also checks, so most mistakes show before saving. */
export function customerDepositSchema(currency: Currency) {
  return z.object({
    customer_id: z.string().min(1, { error: text.customerRequired }),
    invoice_date: requiredDate(text.invoiceDateRequired),
    customer_reference: documentText('short'),
    notes: documentText('long'),
    // A Draf may be saved without them; Ajukan asks for both.
    description: documentText('long'),
    amount: positiveAmount(currency, text, { partial: true }),
    tax_code_id: z.string(),
  }) satisfies z.ZodType<CustomerDepositValues>;
}

/** Every field the form shows a server error on, in order on screen. */
export const customerDepositFields = [
  'customer_id',
  'invoice_date',
  'description',
  'amount',
  'tax_code_id',
  'customer_reference',
  'notes',
] as const;

export function newCustomerDepositValues(today: string): CustomerDepositValues {
  return {
    customer_id: '',
    invoice_date: today,
    customer_reference: '',
    notes: '',
    description: '',
    amount: '',
    tax_code_id: '',
  };
}

export function customerDepositValues(deposit: CustomerDeposit): CustomerDepositValues {
  return {
    customer_id: deposit.customer.id,
    invoice_date: deposit.invoice_date,
    customer_reference: deposit.customer_reference ?? '',
    notes: deposit.notes ?? '',
    description: deposit.description,
    amount:
      deposit.amount === undefined ? '' : formatAmount(deposit.amount, deposit.currency.minor_unit),
    tax_code_id: deposit.tax_code?.id ?? '',
  };
}

/** The request for values that passed the schema: numbers become exact decimal strings. */
export function customerDepositInput(
  values: CustomerDepositValues,
  { options, saved }: { options: CustomerDepositFormOptions; saved: CustomerDeposit | undefined },
): CustomerDepositInput {
  const customer = options.customers.find(({ id }) => id === values.customer_id);
  return {
    customer_id: values.customer_id,
    invoice_date: values.invoice_date,
    // Due as an invoice is; the schema holds both of what it is worked out from.
    due_date: invoiceDueDate(values, customer, saved) ?? values.invoice_date,
    ...(values.customer_reference === '' ? {} : { customer_reference: values.customer_reference }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    ...(values.description === '' ? {} : { description: values.description }),
    ...(values.amount.trim() === '' ? {} : { amount: parseAmount(values.amount) ?? values.amount }),
    ...(values.tax_code_id === '' ? {} : { tax_code_id: values.tax_code_id }),
  };
}
