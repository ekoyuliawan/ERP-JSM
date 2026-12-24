const monthFormat = new Intl.DateTimeFormat('id-ID', { month: 'long', timeZone: 'UTC' });

/** Indonesian month names, January first: monthNames[0] is "Januari". */
export const monthNames = Array.from({ length: 12 }, (_, i) =>
  monthFormat.format(Date.UTC(2000, i, 1)),
);

/** Months as Select options, valued 1 (Januari) to 12 (Desember) like the API. */
export const monthOptions = monthNames.map((label, i) => ({ label, value: i + 1 }));

/** `name` in the capitals `written` has: all of them, none, or the first. */
function capitalsLike(written: string, name: string): string {
  if (written === written.toUpperCase()) {
    return name.toUpperCase();
  }
  return written === written.toLowerCase() ? name.toLowerCase() : name;
}

/** The month of an API date as a text names it, e.g. "Desember 2026". */
export function monthYear(date: string): string {
  return `${monthNames[Number(date.slice(5, 7)) - 1] ?? ''} ${date.slice(0, 4)}`;
}

/**
 * `text` with the month name of the date `from` turned into that of `to`, and the year written
 * after it along with it. A month followed by another year speaks of another period and stays,
 * as does a year on its own, such as that of a contract number.
 */
export function moveMonth(text: string, from: string, to: string): string {
  const [fromName = '', fromYear] = monthYear(from).split(' ');
  const [toName = '', toYear = ''] = monthYear(to).split(' ');
  return text.replace(
    new RegExp(`\\b(${fromName})\\b(?:(\\s+|\\s*[-/]\\s*)(\\d{4})\\b)?`, 'gi'),
    (found: string, name: string, separator: string | undefined, year: string | undefined) => {
      if (year !== undefined && year !== fromYear) {
        return found;
      }
      const written = capitalsLike(name, toName);
      return year === undefined ? written : `${written}${separator ?? ''}${toYear}`;
    },
  );
}
