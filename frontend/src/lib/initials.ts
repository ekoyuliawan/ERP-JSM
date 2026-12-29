/** The words of a company's name that say its form, not who it is. */
const companyForms = new Set(['PT', 'CV', 'UD', 'PD', '(PERSERO)', 'TBK']);

/** What stands before a person's name in Indonesia without being part of it, dots left out. */
const personTitles = new Set(['PROF', 'DR', 'DRS', 'DRA', 'IR', 'H', 'HJ', 'KH']);

// By what is read as one letter, which an emoji or an accent may spell with several characters.
const letters = new Intl.Segmenter('id', { granularity: 'grapheme' });
const lettersOf = (word: string) => Array.from(letters.segment(word), ({ segment }) => segment);
const first = (word: string) => lettersOf(word)[0] ?? '';

/** The words that say who it is, or all of them when none does. */
function ownWords(words: readonly string[], others: ReadonlySet<string>) {
  const own = words.filter((word) => !others.has(word.replaceAll('.', '').toUpperCase()));
  return own.length > 0 ? own : words;
}

/** "JSM" for "PT Jaya Sentosa Makmur": what stands in for a logo. */
export function companyInitials(name: string): string {
  const said = ownWords(
    name.split(/[\s.,-]+/).filter((word) => word !== ''),
    companyForms,
  );
  // One word has one initial, which says little: its first letters stand for it.
  const initials = said.length === 1 ? said.flatMap(lettersOf) : said.map(first);
  return initials.slice(0, 3).join('').toUpperCase();
}

/** "SR" for "Siti Rahma", also with titles: "Dr. Hj. Siti Rahma, S.E.". */
export function personInitials(name: string): string {
  // Split at spaces alone: the name may be an email. What follows a comma is a degree.
  const [person = ''] = name.split(',');
  return ownWords(person.trim().split(/\s+/), personTitles)
    .slice(0, 2)
    .map(first)
    .join('')
    .toUpperCase();
}
