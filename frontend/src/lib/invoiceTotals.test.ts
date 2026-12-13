import { describe, expect, it } from 'vitest';

import { invoiceTotals, linePreview } from './invoiceTotals';

// PPN12: DPP Nilai Lain 11/12 and PPN 12% (spec #54 worked examples).
const ppn12 = { dppNumerator: 11, dppDenominator: 12, ppnRate: '0.12' };

describe('pratinjau Faktur Penjualan', () => {
  it.each([
    ['1', '12000000', ppn12, { amount: '12000000', dpp: '11000000', ppn: '1320000' }],
    ['1', '100001', ppn12, { amount: '100001', dpp: '91667.58', ppn: '11000.11' }],
    ['1', '1000000000', ppn12, { amount: '1000000000', dpp: '916666666.67', ppn: '110000000' }],
    ['3', '33333,335', null, { amount: '100000.01', dpp: '0', ppn: '0' }],
    // 0,06 × 11/12 is 0,055 and 0,01 × 50% is 0,005: each rounds half-up to the sen.
    ['1', '0,06', ppn12, { amount: '0.06', dpp: '0.06', ppn: '0.01' }],
    [
      '1',
      '0,01',
      { dppNumerator: 1, dppDenominator: 1, ppnRate: '0.5' },
      { amount: '0.01', dpp: '0.01', ppn: '0.01' },
    ],
    ['2,5', '1.000,5', null, { amount: '2501.25', dpp: '0', ppn: '0' }],
  ])(
    '%s × %s menghitung Jumlah, DPP, dan PPN seperti server',
    (quantity, unitPrice, rule, want) => {
      expect(linePreview(quantity, unitPrice, rule, 2)).toEqual(want);
    },
  );

  it('tidak menghitung baris yang kuantitas atau harganya belum terbaca', () => {
    expect(linePreview('', '1000', ppn12, 2)).toBeNull();
    expect(linePreview('1', 'seribu', ppn12, 2)).toBeNull();
  });

  it('menjumlahkan Subtotal, DPP, PPN, dan Total = Subtotal + PPN', () => {
    const lines = [
      linePreview('1', '100001', ppn12, 2),
      linePreview('1', '1000000000', ppn12, 2),
      linePreview('3', '33333,335', null, 2),
      null,
    ];
    expect(invoiceTotals(lines)).toEqual({
      subtotal: '1000200001.01',
      totalDpp: '916758334.25',
      totalPpn: '110011000.11',
      total: '1110211001.12',
    });
  });
});
