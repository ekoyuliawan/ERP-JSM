import { type DocumentSearch, documentListQuery } from './documentSearch';
import { settlementListQuery } from './settlementSearch';
import { taxInvoiceListQuery } from './taxInvoiceForm';

/**
 * What an export of a list asks for: the list's own query without its page, and the ids of the
 * chosen where only those are wanted.
 */
export function exportListQuery(
  search: DocumentSearch,
  ids: readonly string[] | undefined,
): object {
  const query = settlementListQuery(taxInvoiceListQuery(documentListQuery(search)));
  const narrowing = Object.entries(query).filter(([key]) => key !== 'page' && key !== 'page_size');
  return { ...Object.fromEntries(narrowing), ...(ids !== undefined && { ids }) };
}
