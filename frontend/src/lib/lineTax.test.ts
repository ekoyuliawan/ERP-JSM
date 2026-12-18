import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import vectorsJson from '../../../api/tax-vectors.json?raw';
import { documentTotals, previewLine, priceLine, type TaxRule } from './lineTax';

// The worked examples the finance Go tests run too, so the preview cannot drift from the server.
const vectorLine = z.object({
  quantity: z.string(),
  unit_price: z.string(),
  rule: z.string().nullable(),
});
const vectors = z
  .object({
    minor_unit: z.number(),
    rules: z.record(
      z.string(),
      z.object({
        dpp_numerator: z.number(),
        dpp_denominator: z.number(),
        ppn_rate: z.string(),
        pph23_rate: z.string(),
      }),
    ),
    lines: z.array(
      vectorLine.extend({
        name: z.string(),
        amount: z.string(),
        dpp: z.string(),
        ppn: z.string(),
        pph23: z.string(),
      }),
    ),
    documents: z.array(
      z.object({
        name: z.string(),
        lines: z.array(vectorLine),
        subtotal: z.string(),
        total_dpp: z.string(),
        total_ppn: z.string(),
        total: z.string(),
        estimated_pph23: z.string(),
      }),
    ),
  })
  .parse(JSON.parse(vectorsJson));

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

function priced(line: z.infer<typeof vectorLine>) {
  return priceLine(line.quantity, line.unit_price, ruleOf(line.rule), vectors.minor_unit);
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

  it('membaca kuantitas dan harga yang diketik cara id-ID', () => {
    expect(previewLine('2,5', '1.000,5', null, 2)).toEqual({
      amount: '2501.25',
      dpp: '0',
      ppn: '0',
      pph23: '0',
    });
  });

  it('tidak menghitung baris yang kuantitas atau harganya belum terbaca', () => {
    const ppn12 = { dppNumerator: 11, dppDenominator: 12, ppnRate: '0.12', pph23Rate: '0.02' };
    expect(previewLine('', '1000', ppn12, 2)).toBeNull();
    expect(previewLine('1', 'seribu', ppn12, 2)).toBeNull();
  });

  it('menjumlahkan hanya baris yang sudah terbaca', () => {
    expect(documentTotals([previewLine('1', '100001', null, 2), null])).toEqual({
      subtotal: '100001',
      totalDpp: '0',
      totalPpn: '0',
      total: '100001',
      estimatedPph23: '0',
    });
  });
});
