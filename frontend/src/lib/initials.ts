/** The words of a company's name that say its form, not who it is. */
const companyForms = new Set(['PT', 'CV', 'UD', 'PD', '(PERSERO)', 'TBK']);

const first = (word: string) => Array.from(word)[0] ?? '';
const wordsOf = (name: string) => name.split(/[\s.,-]+/).filter((word) => word !== '');

/** "JSM" for "PT Jaya Sentosa Makmur": what stands in for a logo. */
export function companyInitials(name: string): string {
  const words = wordsOf(name);
  const own = words.filter((word) => !companyForms.has(word.toUpperCase()));
  const said = own.length > 0 ? own : words;
  // One word has one initial, which says little: its first letters stand for it.
  const letters = said.length === 1 ? said.flatMap((word) => Array.from(word)) : said.map(first);
  return letters.slice(0, 3).join('').toUpperCase();
}

/** "SR" for "Siti Rahma". */
export function personInitials(name: string): string {
  // Split at spaces alone: the name may be an email.
  return name.trim().split(/\s+/).slice(0, 2).map(first).join('').toUpperCase();
}
