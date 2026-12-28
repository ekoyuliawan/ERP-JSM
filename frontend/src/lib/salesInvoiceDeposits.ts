import type { Currency, OpenCustomerDeposit, SalesInvoice } from './api/client';
import { depositRefusalOf, takenShare } from './depositDeduction';
import { messages } from './messages';

/**
 * What a Uang Muka Pelanggan chosen on the form takes: the amount typed and its PPN and PPh 23. One
 * no longer offered keeps the figures the invoice was saved with.
 */
export function chosenCustomerShare(
  chosen: { customer_deposit_id: string; amount: string },
  offered: readonly OpenCustomerDeposit[] | undefined,
  saved: SalesInvoice | undefined,
  currency: Currency,
) {
  return takenShare(
    chosen.amount,
    offered?.find(({ id }) => id === chosen.customer_deposit_id),
    saved?.deposits.find(
      ({ customer_deposit_id }) => customer_deposit_id === chosen.customer_deposit_id,
    ),
    currency,
  );
}

/** Why an invoice dated `invoiceDate` cannot deduct the deposit, if it cannot. */
export function customerDepositRefusal(deposit: OpenCustomerDeposit, invoiceDate: string) {
  return depositRefusalOf(
    deposit.invoice_date,
    deposit.paid_on,
    invoiceDate,
    messages.salesInvoices,
  );
}
