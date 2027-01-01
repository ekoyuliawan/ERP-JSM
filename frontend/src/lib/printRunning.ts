/** The longest a part may run: a sheet's margin holds two lines of words, not four. */
const longest = 70;

const shortened = (part: string) =>
  part.length > longest ? `${part.slice(0, longest - 1).trimEnd()}…` : part;

/**
 * The words at the head of every later sheet of a print: its title and number, then whatever else
 * tells it from another, such as the Pelanggan or that it is cancelled.
 */
export const runningWords = (...parts: (string | false | undefined)[]): string =>
  parts
    .filter((part): part is string => typeof part === 'string' && part !== '')
    .map(shortened)
    .join(', ');
