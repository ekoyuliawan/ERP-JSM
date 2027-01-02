const partOfAWord = /[\p{L}\p{N}]/u;

/** Whether the code, or one of the words, of `label` begins with what was typed. */
function startsAWord(label: string, typed: string): boolean {
  for (let at = label.indexOf(typed); at >= 0; at = label.indexOf(typed, at + 1)) {
    if (at === 0 || !partOfAWord.test(label.charAt(at - 1))) {
      return true;
    }
  }
  return false;
}

/**
 * The order of what a search finds: a choice with a word that begins with what was typed comes
 * before one that only holds it, and within each the choices keep their order. In the shape a
 * Select's `filterSort` takes.
 */
export function byWordStart(
  a: { label?: unknown },
  b: { label?: unknown },
  { searchValue }: { searchValue: string },
): number {
  // A Select sorts at every render, also closed: with nothing typed a long form pays for no words.
  if (searchValue === '') {
    return 0;
  }
  const typed = searchValue.toLowerCase();
  const rank = ({ label }: { label?: unknown }) =>
    typeof label === 'string' && startsAWord(label.toLowerCase(), typed) ? 0 : 1;
  return rank(a) - rank(b);
}
