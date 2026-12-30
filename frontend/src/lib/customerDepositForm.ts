import { z } from 'zod';

import type {
  Currency,
  CustomerDeposit,
  CustomerDepositFormOptions,
  CustomerDepositInput,
} from './api/client';
import { requiredDate } from './dates';
import { documentText, positiveAmount } from './documentForm';
import { documentTotals, previewLine, taxRuleOf } from './lineTax';
import { messages } from './messages';
import { formatAmount, parseAmount } from './money';
import { invoiceDueDate, invoiceVatCollector } from './salesInvoiceForm';
import { filledVatCollected } from './vatCollector';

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
  /** PPN dipungut Pelanggan as the User chose it; null follows the limit of the Pelanggan. */
  ppn_collected_by_customer: boolean | null;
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
    ppn_collected_by_customer: z.boolean().nullable(),
  }) satisfies z.ZodType<CustomerDepositValues>;
}

/** Every field the form shows a server error on, in order on screen. */
export const customerDepositFields = [
  'customer_id',
  'invoice_date',
  'description',
  'amount',
  'tax_code_id',
  'ppn_collected_by_customer',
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
    ppn_collected_by_customer: null,
  };
}

/** Whether the value lacks what Ajukan asks of it, which a Draf is saved without. */
export function lacksDepositValue(description: string, amount: string): boolean {
  return description.trim() === '' || amount.trim() === '';
}

/** The totals of the one value as the server will work them out; only a complete one counts. */
export function customerDepositTotals(
  {
    description,
    amount,
    tax_code_id,
  }: Pick<CustomerDepositValues, 'description' | 'amount' | 'tax_code_id'>,
  { tax_codes, currency }: CustomerDepositFormOptions,
) {
  const taxCode = tax_codes.find(({ id }) => id === tax_code_id);
  return documentTotals([
    lacksDepositValue(description, amount)
      ? null
      : previewLine('1', amount, taxCode === undefined ? null : taxRuleOf(taxCode), currency),
  ]);
}

export function customerDepositValues(deposit: CustomerDeposit): CustomerDepositValues {
  // A Draf whose stored choice differs from the fill-in was chosen by the User.
  const filled = filledVatCollected(deposit.vat_collector, {
    subtotal: deposit.amount ?? '0',
    total: deposit.total,
    totalPpn: deposit.ppn_amount ?? '0',
  });
  return {
    customer_id: deposit.customer.id,
    invoice_date: deposit.invoice_date,
    customer_reference: deposit.customer_reference ?? '',
    notes: deposit.notes ?? '',
    description: deposit.description,
    amount:
      deposit.amount === undefined ? '' : formatAmount(deposit.amount, deposit.currency.minor_unit),
    tax_code_id: deposit.tax_code?.id ?? '',
    ppn_collected_by_customer:
      deposit.ppn_collected_by_customer === filled ? null : deposit.ppn_collected_by_customer,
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
    // The server keeps it false on a Uang Muka without PPN.
    ppn_collected_by_customer:
      values.ppn_collected_by_customer ??
      filledVatCollected(
        invoiceVatCollector(values.customer_id, customer, saved),
        customerDepositTotals(values, options),
      ),
    // Due as an invoice is; the schema holds both of what it is worked out from.
    due_date: invoiceDueDate(values, customer, saved) ?? values.invoice_date,
    ...(values.customer_reference === '' ? {} : { customer_reference: values.customer_reference }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    ...(values.description === '' ? {} : { description: values.description }),
    ...(values.amount.trim() === '' ? {} : { amount: parseAmount(values.amount) ?? values.amount }),
    ...(values.tax_code_id === '' ? {} : { tax_code_id: values.tax_code_id }),
  };
}
