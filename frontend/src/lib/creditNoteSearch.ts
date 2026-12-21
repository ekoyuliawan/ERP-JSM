import { z } from 'zod';

import { type DateRange, dateBound, documentSearchSchema } from './documentSearch';

const optionalId = z
  .union([z.uuid(), z.literal('')])
  .default('')
  .catch('');

export const creditNoteSearchSchema = documentSearchSchema({
  customer_id: optionalId,
  date_from: dateBound,
  date_to: dateBound,
});

export type CreditNoteSearch = z.infer<typeof creditNoteSearchSchema>;

/** Left out of the URL, so a plain link and the first page of everything look the same. */
export const creditNoteSearchDefaults: CreditNoteSearch = {
  page: 1,
  status: 'all',
  customer_id: '',
  date_from: '',
  date_to: '',
};

export const creditNoteDateRange: DateRange<CreditNoteSearch> = {
  from: 'date_from',
  to: 'date_to',
};

/**
 * What the form of a new Nota Kredit may be opened with: the Faktur Penjualan it cancels, as its page
 * links to it. A value that is no id is left out, so the form opens empty instead of failing.
 */
export const newCreditNoteSearchSchema = z.object({
  sales_invoice_id: z.uuid().optional().catch(undefined),
});
