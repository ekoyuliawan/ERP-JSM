import { describe, expect, it } from 'vitest';

import type { BankReconciliationLine } from './api/client';
import { isLineFound, linesClicked } from './bankReconciliation';

const line: BankReconciliationLine = {
  id: '0190f1d2-0000-7000-8000-000000c00900',
  entry_date: '2026-03-02',
  source_number: 'PV/BCA/2026/03/0001',
  source_type: 'VENDOR_PAYMENT',
  description: 'Pembayaran Vendor PV/BCA/2026/03/0001 kepada PT Gudang Aman',
  side: 'CREDIT',
  amount: '1000',
  is_ticked: false,
};

describe('isLineFound', () => {
  // The row reads the Keterangan without its number, which stands between two words as kept.
  it('finds the words as the row reads them, and as they are kept', () => {
    expect(isLineFound(line, 'Vendor kepada')).toBe(true);
    expect(isLineFound(line, 'Vendor PV/BCA/2026/03/0001 kepada')).toBe(true);
    expect(isLineFound(line, 'Vendor dari')).toBe(false);
  });
});

describe('linesClicked', () => {
  const shown = ['a', 'b', 'c', 'd'];

  it('is the line itself without a line to start from', () => {
    expect(linesClicked(shown, undefined, 'c')).toEqual(['c']);
  });

  it('runs from the line last clicked to this one, either way, in the order shown', () => {
    expect(linesClicked(shown, 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(linesClicked(shown, 'd', 'b')).toEqual(['b', 'c', 'd']);
  });

  it('is the line itself where the line to start from is no longer shown', () => {
    expect(linesClicked(shown, 'x', 'b')).toEqual(['b']);
  });
});
