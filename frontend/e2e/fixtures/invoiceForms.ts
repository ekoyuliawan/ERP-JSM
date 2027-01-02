// Drafts of 60 worst-case lines for Penerimaan Pelanggan, Nota Kredit, and Pembayaran Vendor (#280,
// #524).
import { type Schemas, customer, idr, line, me, unbroken } from '../fixtures.ts';
import { bankAccount } from './records.ts';
import { note, payment, vendor, vendorPayment } from './documents.ts';

export const creator: Schemas['Me'] = {
  ...me,
  permissions: [
    ...me.permissions,
    'customer_payment.create',
    'customer_payment.submit',
    'credit_note.create',
    'credit_note.submit',
    'vendor_payment.create',
    'vendor_payment.submit',
  ],
};
export const invoiceId = (index: number) =>
  `0190f1d2-0000-7000-8000-00000c${String(100000 + index)}`;
// Amounts of 13 digits, and a deduction of the most its narrower column holds.
export const big = '9999999999999';
export const deduction = '999999999';
/** Two other Diajukan documents that name the same one and are not posted yet (#821, #825). */
export const receiptClaims: Schemas['PendingCustomerPayment'][] = [5, 6].map((no) => ({
  customer_payment_id: `0190f1d2-0000-7000-8000-00000000a11${String(no)}`,
  draft_code: `DRAFT-000${String(no)}`,
  approved: no === 5,
  settled: big,
}));
export const refundClaims: Schemas['PendingCustomerRefund'][] = [5, 6].map((no) => ({
  customer_refund_id: `0190f1d2-0000-7000-8000-00000000a41${String(no)}`,
  draft_code: `DRAFT-000${String(no)}`,
  approved: no === 5,
  amount: big,
}));
export const open: Schemas['OpenInvoice'][] = Array.from({ length: 60 }, (_, index) => ({
  kind: index % 2 === 0 ? 'SALES_INVOICE' : 'OPENING_RECEIVABLE',
  id: invoiceId(index),
  number: `INV/2026/12/${String(1000 + index)}`,
  invoice_date: '2026-03-01',
  due_date: '2026-03-31',
  total: big,
  outstanding: big,
  estimated_pph23: '0',
  discount: '0',
  // The first Faktur is claimed by two other Diajukan receipts, and the third row by one.
  pending_payments: receiptClaims.slice(0, [2, 0, 1][index] ?? 0),
}));
export const worstPayment: Schemas['CustomerPayment'] = {
  ...payment,
  id: '0190f1d2-0000-7000-8000-00000000a110',
  status: 'DRAFT',
  number: undefined,
  cash_received: big,
  // Every line's PPh 23 and discount differ from what is expected, so each says so under it.
  allocations: open.map((invoice, index) => ({
    line_no: index + 1,
    invoice: {
      kind: invoice.kind,
      id: invoice.id,
      number: invoice.number,
      invoice_date: invoice.invoice_date,
      due_date: invoice.due_date,
    },
    cash: big,
    discount: deduction,
    pph23_withheld: deduction,
    credit_used: deduction,
    settled: big,
    outstanding: invoice.outstanding,
    pending_payments: invoice.pending_payments,
  })),
  total_settled: big,
  overpayment: '0',
};
export const taxRule: Schemas['InvoiceTaxCode'] = {
  id: '0190f1d2-0000-7000-8000-0000000d0012',
  code: 'PPN12',
  name: 'PPN 12%',
  dpp_numerator: 11,
  dpp_denominator: 12,
  ppn_rate: '0.12',
  pph23_rate: '0.02',
};
export const invoiceLines: Schemas['CancellableLine'][] = Array.from(
  { length: 60 },
  (_, index) => ({
    invoice_line_no: index + 1,
    item: line.item,
    description: unbroken,
    tax_code: taxRule,
    amount: big,
    cancelled: '0',
    dpp_left: big,
    ppn_left: big,
    revenue_account: line.revenue_account,
  }),
);
export const worstNote: Schemas['CreditNote'] = {
  ...note,
  id: '0190f1d2-0000-7000-8000-00000000a210',
  status: 'DRAFT',
  number: undefined,
  reason: unbroken,
  lines: invoiceLines.map((each, index) => ({
    line_no: index + 1,
    invoice_line_no: each.invoice_line_no,
    item: each.item,
    description: each.description,
    invoice_line_amount: each.amount,
    incomplete: false,
    tax_code: line.tax_code,
    amount: big,
    dpp_amount: big,
    ppn_amount: big,
    revenue_account: each.revenue_account,
  })),
};
export const vendorClaims: Schemas['PendingVendorPayment'][] = [5, 6].map((no) => ({
  vendor_payment_id: `0190f1d2-0000-7000-8000-00000000a31${String(no)}`,
  draft_code: `DRAFT-000${String(no)}`,
  approved: no === 5,
  settled: big,
}));
export const openBills: Schemas['OpenBill'][] = Array.from({ length: 60 }, (_, index) => ({
  kind: 'AP_BILL',
  id: invoiceId(index),
  number: `TV/2026/12/${String(1000 + index)}`,
  vendor_bill_number: `INV-VENDOR/2026/12/${String(1000 + index)}`,
  bill_date: '2026-03-01',
  posting_date: '2026-03-01',
  due_date: '2026-03-31',
  total: big,
  outstanding: big,
  discount: '0',
  // The first two are claimed by two and by one other Diajukan payment (#821).
  pending_payments: vendorClaims.slice(0, Math.max(0, 2 - index)),
}));
export const worstVendorPayment: Schemas['VendorPayment'] = {
  ...vendorPayment,
  id: '0190f1d2-0000-7000-8000-00000000a310',
  status: 'DRAFT',
  number: undefined,
  vendor: { ...vendor, name: unbroken },
  allocations: openBills.map((bill, index) => ({
    line_no: index + 1,
    bill: {
      kind: bill.kind,
      id: bill.id,
      document_id: bill.id,
      number: bill.number,
      vendor_bill_number: bill.vendor_bill_number,
      posting_date: bill.posting_date,
      due_date: bill.due_date,
    },
    cash: big,
    discount: deduction,
    settled: big,
    outstanding: bill.outstanding,
    pending_payments: bill.pending_payments,
  })),
  total_cash: big,
  total_discount: '0',
};
export const instead = {
  '/api/v1/me': creator,
  '/api/v1/customer-payments/form-options': {
    currency: idr,
    customers: [customer],
    cash_accounts: [bankAccount],
  },
  '/api/v1/customer-payments/open-invoices': { items: open },
  [`/api/v1/customer-payments/${worstPayment.id}`]: worstPayment,
  [`/api/v1/customers/${customer.id}/credit`]: {
    currency: idr,
    available: big,
    sources: [],
    pending_refunds: [],
  },
  '/api/v1/credit-notes/form-options': {
    currency: idr,
    invoices: [
      {
        id: note.sales_invoice.id,
        number: note.sales_invoice.number,
        invoice_date: note.sales_invoice.invoice_date,
        customer,
        total: big,
        ppn_collected_by_customer: false,
        outstanding: big,
        pph23_withheld_left: '0',
        deposit_pph23_withheld_left: '0',
        tax: note.invoice_tax,
      },
    ],
  },
  '/api/v1/credit-notes/invoice-lines': { items: invoiceLines },
  [`/api/v1/credit-notes/${worstNote.id}`]: worstNote,
  '/api/v1/vendor-payments/form-options': {
    currency: idr,
    vendors: [{ ...vendor, name: unbroken }],
    cash_accounts: [bankAccount],
    fee_accounts: [],
    cost_centers: [],
  },
  '/api/v1/vendor-payments/open-bills': { items: openBills },
  [`/api/v1/vendor-payments/${worstVendorPayment.id}`]: worstVendorPayment,
};
