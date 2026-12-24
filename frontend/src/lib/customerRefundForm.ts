import { z } from 'zod';

import { requiredDate } from './dates';
import type { Currency, CustomerRefund, CustomerRefundInput } from './api/client';
import { documentText, positiveAmount } from './documentForm';
import { messages } from './messages';
import { formatAmount, parseAmount } from './money';

const text = messages.customerRefunds;

export interface CustomerRefundValues {
  customer_id: string;
  cash_account_id: string;
  document_date: string;
  amount: string;
  reference: string;
  notes: string;
}

/**
 * The draft rules the server also checks, so most mistakes show before saving. Whether the
 * Kredit Pelanggan covers the amount is left to Ajukan: the form only warns.
 */
export function customerRefundSchema(currency: Currency) {
  return z.object({
    customer_id: z.string().min(1, { error: text.customerRequired }),
    cash_account_id: z.string().min(1, { error: text.cashAccountRequired }),
    document_date: requiredDate(text.dateRequired),
    amount: positiveAmount(currency, text),
    reference: documentText('short'),
    notes: documentText('long'),
  }) satisfies z.ZodType<CustomerRefundValues>;
}

/** Every field the form shows a server error on. */
export const customerRefundFields = [
  'customer_id',
  'cash_account_id',
  'document_date',
  'amount',
  'reference',
  'notes',
] as const satisfies readonly (keyof CustomerRefundValues)[];

export function newCustomerRefundValues(today: string): CustomerRefundValues {
  return {
    customer_id: '',
    cash_account_id: '',
    document_date: today,
    amount: '',
    reference: '',
    notes: '',
  };
}

export function customerRefundValues(document: CustomerRefund): CustomerRefundValues {
  return {
    customer_id: document.customer.id,
    cash_account_id: document.cash_account.id,
    document_date: document.document_date,
    amount: formatAmount(document.amount, document.currency.minor_unit),
    reference: document.reference ?? '',
    notes: document.notes ?? '',
  };
}

/** The request for values that passed the schema: the amount becomes an exact decimal string. */
export function customerRefundInput(values: CustomerRefundValues): CustomerRefundInput {
  return {
    customer_id: values.customer_id,
    cash_account_id: values.cash_account_id,
    document_date: values.document_date,
    amount: parseAmount(values.amount) ?? values.amount,
    ...(values.reference === '' ? {} : { reference: values.reference }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
  };
}
