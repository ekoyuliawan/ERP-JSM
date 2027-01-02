import { describe, expect, it } from 'vitest';

import { partyFirst } from './journalWords';

describe('partyFirst', () => {
  it.each([
    ['Penerimaan Pelanggan N/1 dari PT A', 'PT A'],
    ['Pengembalian Dana Pelanggan N/1 kepada PT A', 'PT A'],
    ['Pembayaran Vendor N/1 kepada PT A', 'PT A'],
    ['Kas Keluar N/1 kepada PT A', 'PT A'],
    ['Kas Masuk N/1 dari PT A', 'PT A'],
    ['Faktur Penjualan N/1 - PT A - Cabang', 'PT A - Cabang'],
    ['Uang Muka Pelanggan N/1 - PT A', 'PT A'],
    ['Tagihan Vendor N/1 - PT A', 'PT A'],
    ['Uang Muka Vendor N/1 - PT A', 'PT A'],
    ['Nota Kredit N/1 atas INV/9 - PT A', 'PT A, atas INV/9'],
    ['Transfer Kas/Bank N/1 dari BCA1 ke MANDIRI1', 'BCA1 ke MANDIRI1'],
    // Nothing to put first: only the number, said in its own column, goes.
    ['Kas Keluar N/1', 'Kas Keluar'],
    ['Saldo Awal Piutang N/1', 'Saldo Awal Piutang'],
    ['Pembayaran Vendor kepada PT A', 'Pembayaran Vendor kepada PT A'],
  ])('%s', (description, said) => {
    expect(partyFirst(description, 'N/1')).toBe(said);
  });
});
