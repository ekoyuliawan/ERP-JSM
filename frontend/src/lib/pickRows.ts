/**
 * The rows of a form that settles or cancels what is picked from a list, such as the open invoices
 * of a Pelanggan: every candidate, picked or not, and every line the form holds, also of one the
 * list no longer has.
 */

/** A candidate, or what a line holds of one: `order` is what the rows are sorted by. */
export interface Pickable {
  id: string;
  order: string;
}

export interface PickRow<Candidate extends Pickable, Line extends Pickable> {
  /** Stays the same while the row is picked and unpicked. */
  key: string;
  /** None for a line whose candidate is not in the list. */
  candidate: Candidate | undefined;
  /** What the line holds of it; none while the row is not picked. */
  held: Line | undefined;
  /** The line's place in the form's lines; none while the row is not picked. */
  line: number | undefined;
  /** Where its line goes among the form's lines, were it picked. */
  at: number;
}

/**
 * The candidates in the order given, which is theirs; a line of one that is not among them stands
 * before the first that sorts after it.
 */
export function pickRows<Candidate extends Pickable, Line extends Pickable>(
  candidates: readonly Candidate[],
  lines: readonly Line[],
): PickRow<Candidate, Line>[] {
  interface Entry {
    id: string;
    order: string;
    candidate: Candidate | undefined;
    held: Line | undefined;
    line: number | undefined;
  }
  const entries: Entry[] = candidates.map((candidate) => ({
    id: candidate.id,
    order: candidate.order,
    candidate,
    held: undefined,
    line: undefined,
  }));
  lines.forEach((held, line) => {
    const own = entries.find((entry) => entry.id === held.id && entry.line === undefined);
    if (own !== undefined) {
      own.held = held;
      own.line = line;
      return;
    }
    const after = entries.findIndex((entry) => entry.order > held.order);
    entries.splice(after === -1 ? entries.length : after, 0, {
      id: held.id,
      order: held.order,
      candidate: undefined,
      held,
      line,
    });
  });
  const seen = new Map<string, number>();
  let picked = 0;
  return entries.map(({ id, candidate, held, line }) => {
    const nth = seen.get(id) ?? 0;
    seen.set(id, nth + 1);
    const row = {
      key: nth === 0 ? id : `${id}#${String(nth)}`,
      candidate,
      held,
      line,
      at: picked,
    };
    if (line !== undefined) {
      picked += 1;
    }
    return row;
  });
}

/** Whether `words` hold what is searched for; everything does while nothing is. */
export function isSought(words: string, search: string): boolean {
  return words.toLowerCase().includes(search.trim().toLowerCase());
}
