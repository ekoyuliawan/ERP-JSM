import { describe, expect, it } from 'vitest';

import type { BankReconciliationLine } from './api/client';
import { isLineFound } from './bankReconciliation';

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
