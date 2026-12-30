const monthFormat = new Intl.DateTimeFormat('id-ID', { month: 'long', timeZone: 'UTC' });

/** Indonesian month names, January first: monthNames[0] is "Januari". */
export const monthNames = Array.from({ length: 12 }, (_, i) =>
  monthFormat.format(Date.UTC(2000, i, 1)),
);

const shortMonthFormat = new Intl.DateTimeFormat('id-ID', { month: 'short', timeZone: 'UTC' });

/** The month of an API date in short, e.g. "Des 2026". */
export function shortMonthYear(date: string): string {
  return `${shortMonthFormat.format(new Date(date))} ${date.slice(0, 4)}`;
}

/** Months as Select options, valued 1 (Januari) to 12 (Desember) like the API. */
export const monthOptions = monthNames.map((label, i) => ({ label, value: i + 1 }));

/** `name` in the capitals `written` has: all of them, none, or the first. */
function capitalsLike(written: string, name: string): string {
  if (written === written.toUpperCase()) {
    return name.toUpperCase();
  }
  return written === written.toLowerCase() ? name.toLowerCase() : name;
}

/** The month of an API date: its name, and the year it is in. */
function monthOf(date: string): { name: string; year: string } {
  return { name: monthNames[Number(date.slice(5, 7)) - 1] ?? '', year: date.slice(0, 4) };
}

/** The month of an API date as a text names it, e.g. "Desember 2026". */
export function monthYear(date: string): string {
  const { name, year } = monthOf(date);
  return `${name} ${year}`;
}

/**
 * The months from `from` to `to`, as API dates, the way a bill writes a Periode jasa: "Oktober 2026",
 * "Oktober sampai Desember 2026", "Desember 2026 sampai Januari 2027".
 */
export function monthSpan(from: string, to: string): string {
  const start = monthOf(from);
  const end = monthOf(to);
  if (start.year !== end.year) {
    return `${monthYear(from)} sampai ${monthYear(to)}`;
  }
  return start.name === end.name ? monthYear(from) : `${start.name} sampai ${monthYear(to)}`;
}

/** How many months the month of `to` is after that of `from`, negative when before. */
export function monthsBetween(from: string, to: string): number {
  const at = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
  return at(to) - at(from);
}

/** A month to move in a text, both as API dates. */
export interface MonthMove {
  from: string;
  to: string;
}

/**
 * `text` with the month name of each move's `from` turned into that of its `to`, and the year
 * written right after it along with it: "Desember 2026", "Desember, 2026", "Desember '26". A month
 * followed by another year speaks of another period and stays, as does a year on its own, such
 * as that of a contract number. All the moves are made at once, so that a month one of them writes
 * is not moved again by the next. `moved` are those that changed something.
 */
export function moveMonths(
  text: string,
  moves: readonly MonthMove[],
): { text: string; moved: MonthMove[] } {
  const all = moves.map((move) => ({ move, old: monthOf(move.from), next: monthOf(move.to) }));
  const names = [...new Set(all.map(({ old }) => old.name))].join('|');
  const applied = new Set<MonthMove>();
  const moved = text.replace(
    new RegExp(`\\b(${names})\\b(?:([\\s,(/-]{0,3})(\\d{4}|['’]\\d{2})\\b)?`, 'gi'),
    (found: string, name: string, separator: string | undefined, year: string | undefined) => {
      // Written whole, or as its last two digits after an apostrophe.
      const mark = year === undefined || year.length === 4 ? '' : year.slice(0, 1);
      const written = (whole: string) => (mark === '' ? whole : mark + whole.slice(-2));
      // Without a year, the earliest of the moves with that month name speaks for it.
      const match = all.find(
        ({ old }) =>
          old.name.toLowerCase() === name.toLowerCase() &&
          (year === undefined || year === written(old.year)),
      );
      if (match === undefined) {
        return found;
      }
      const result =
        capitalsLike(name, match.next.name) +
        (year === undefined ? '' : `${separator ?? ''}${written(match.next.year)}`);
      if (result !== found) {
        applied.add(match.move);
      }
      return result;
    },
  );
  return { text: moved, moved: moves.filter((move) => applied.has(move)) };
}
