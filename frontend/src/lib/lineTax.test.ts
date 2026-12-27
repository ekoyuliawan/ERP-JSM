import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { vectors, type vectorLine } from '../test/taxVectors';
import { documentTotals, forPayee, previewLine, priceLine, type TaxRule } from './lineTax';

function ruleOf(name: string | null): TaxRule | null {
  if (name === null) {
    return null;
  }
  const rule = vectors.rules[name];
  if (rule === undefined) {
    throw new Error(`tax vectors name rule ${name}, which they do not define`);
  }
  return {
    dppNumerator: rule.dpp_numerator,
    dppDenominator: rule.dpp_denominator,
    ppnRate: rule.ppn_rate,
    pph23Rate: rule.pph23_rate,
  };
}

const IDR = { code: vectors.currency_code, minor_unit: vectors.minor_unit };

function priced(line: z.infer<typeof vectorLine>) {
  const rule = ruleOf(line.rule);
  const withheld = rule === null ? null : forPayee(rule, line.without_npwp !== true);
  return priceLine(line.quantity, line.unit_price, withheld, IDR);
}

describe('harga baris pajak', () => {
  it.each(vectors.lines)('$name: seperti server', (line) => {
    expect(priced(line)).toEqual({
      amount: line.amount,
      dpp: line.dpp,
      ppn: line.ppn,
      pph23: line.pph23,
    });
  });

  it.each(vectors.documents)('$name: total dokumen seperti server', (document) => {
    expect(documentTotals(document.lines.map(priced))).toEqual({
      subtotal: document.subtotal,
      totalDpp: document.total_dpp,
      totalPpn: document.total_ppn,
      total: document.total,
      estimatedPph23: document.estimated_pph23,
    });
  });

  it('membulatkan DPP dan PPN mata uang selain rupiah ke satuan terkecilnya', () => {
    const ppn12 = { dppNumerator: 11, dppDenominator: 12, ppnRate: '0.12', pph23Rate: '0' };
    expect(priceLine('1', '100001', ppn12, { code: 'USD', minor_unit: 2 })).toMatchObject({
      dpp: '91667.58',
      ppn: '11000.11',
    });
  });

  it('membaca kuantitas dan harga yang diketik cara id-ID', () => {
    expect(previewLine('2,5', '1.000,5', null, IDR)).toEqual({
      amount: '2501.25',
      dpp: '0',
      ppn: '0',
      pph23: '0',
    });
  });

  it('tidak menghitung baris yang kuantitas atau harganya belum terbaca', () => {
    const ppn12 = { dppNumerator: 11, dppDenominator: 12, ppnRate: '0.12', pph23Rate: '0.02' };
    expect(previewLine('', '1000', ppn12, IDR)).toBeNull();
    expect(previewLine('1', 'seribu', ppn12, IDR)).toBeNull();
  });

  it('menjumlahkan hanya baris yang sudah terbaca', () => {
    expect(documentTotals([previewLine('1', '100001', null, IDR), null])).toEqual({
      subtotal: '100001',
      totalDpp: '0',
      totalPpn: '0',
      total: '100001',
      estimatedPph23: '0',
    });
  });
});
