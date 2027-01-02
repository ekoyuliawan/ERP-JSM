import { createContext } from 'react';

import { messages } from './messages';

/** Whether the isian stands above a form's lines, only as wide as a date (HeaderField). */
export const InDateWidth = createContext(false);

/**
 * What is said under a date of that width. A message naming a long label took two lines there and
 * covered what is below; the label stands right over it, and the list of the form's mistakes still
 * says the whole of it (#724).
 */
export const underDate = (message: string) =>
  /wajib diisi$/i.test(message) ? messages.date.required : message;

/** The server's refusal of a date in a Periode Fiskal that is not open (FISCAL_PERIOD_CLOSED). */
export const isPeriodRefusal = (message: string) =>
  message.includes('tidak berada di Periode Fiskal yang terbuka');
