/** The longest a part may run: a sheet's margin holds two lines of words, not four. */
const longest = 70;

/** By characters, so that none made of two units, such as an emoji, is cut in half. */
const shortened = (part: string) => {
  const characters = Array.from(part);
  return characters.length > longest
    ? `${characters
        .slice(0, longest - 1)
        .join('')
        .trimEnd()}…`
    : part;
};

/**
 * The words at the head of every later sheet of a print: its title and number, then whatever else
 * tells it from another, such as the Pelanggan or that it is cancelled.
 */
export const runningWords = (...parts: (string | false | undefined)[]): string =>
  parts
    .filter((part): part is string => typeof part === 'string' && part !== '')
    .map(shortened)
    .join(', ');
