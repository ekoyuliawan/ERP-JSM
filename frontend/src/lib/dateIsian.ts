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
  message.endsWith('wajib diisi') ? messages.date.required : message;
