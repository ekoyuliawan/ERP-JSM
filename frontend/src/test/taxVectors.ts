import { z } from 'zod';

import vectorsJson from '../../../api/tax-vectors.json?raw';

// The worked examples the finance Go tests run too, so the preview cannot drift from the server.
export const vectorLine = z.object({
  quantity: z.string(),
  unit_price: z.string(),
  rule: z.string().nullable(),
  /** A line withheld from a payee without NPWP. */
  without_npwp: z.boolean().optional(),
});
export const vectors = z
  .object({
    currency_code: z.string(),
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
