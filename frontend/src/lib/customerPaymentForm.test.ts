import { describe, expect, it } from 'vitest';

import { customerPayment } from '../test/documents';
import type { OpenInvoice } from './api/client';
import { customerPaymentValues, linesForOpenInvoices } from './customerPaymentForm';

/** The open invoices the saved Draf settles, with more known of them than a row saves. */
const openInvoices: OpenInvoice[] = customerPayment
  .draft()
  .allocations.map(({ invoice, cash }) => ({
    ...invoice,
    total: cash,
    outstanding: cash,
    estimated_pph23: '0',
    discount: '0',
  }));

describe('baris form Penerimaan Pelanggan', () => {
  it('sama persis antara Draf tersimpan dan faktur terbuka yang menghasilkan alokasi itu', () => {
    const saved = customerPaymentValues(customerPayment.draft());

    expect(linesForOpenInvoices(openInvoices, saved.cash_received, 2)).toStrictEqual(saved.lines);
  });
});
