import { createContext } from 'react';
import { z } from 'zod';

import { documentPageSize } from './documentSearch';
import { printedTypes } from './sourceDocuments';

/**
 * Which documents the print of several is of: the rows chosen on one page of a list. An address
 * that names them wrongly names none.
 */
export const printBatchSearchSchema = z
  .object({
    type: z.enum(printedTypes),
    ids: z.array(z.uuid()).min(1).max(documentPageSize),
  })
  .partial()
  .transform(({ type = 'SALES_INVOICE', ids = [] }) => ({ type, ids }))
  .catch({ type: 'SALES_INVOICE', ids: [] });

/**
 * Set while several documents are printed on one page: its one Cetak waits for each of them to
 * `settle`, by the document's id or the version of the logo it carries.
 */
export const PrintBatchContext = createContext<{ settle: (of: string) => void } | undefined>(
  undefined,
);
