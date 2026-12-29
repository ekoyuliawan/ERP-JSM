import { useCallback } from 'react';

import type { Picks } from '../components/DocumentFormPage';
import { type Pickable, type PickRow, pickRows } from '../lib/pickRows';

interface PickRowsOf<Candidate extends Pickable, Line extends object> {
  /** What can be picked, in the order of the rows. The same array until its list is loaded again. */
  candidates: readonly Candidate[];
  /** The form's lines as they are now. The same function each time. */
  lines: () => readonly Line[];
  /** What a line holds of its candidate. The same function each time. */
  held: (line: Line) => Pickable;
  /** The line of a candidate as typing in its row starts it. The same function each time. */
  started: (candidate: Candidate) => Line;
  /** The line of a candidate as checking its row makes it. The same function each time. */
  checked: (candidate: Candidate) => Line;
  picks: Picks;
  /** Whether a candidate can be picked at all; every one can when left out. The same function each time. */
  canPick?: ((candidate: Candidate) => boolean) | undefined;
}

/**
 * The rows of a form whose lines are picked from a list, and what picks and unpicks them. What
 * picks a row stays the same until the candidates change, so rows that did not change are not drawn
 * again.
 */
export function usePickRows<Candidate extends Pickable, Line extends object>({
  candidates,
  lines,
  held,
  started,
  checked,
  picks,
  canPick,
}: PickRowsOf<Candidate, Line>) {
  const rows = pickRows(candidates, lines().map(held));
  // Where the row's line goes, by the lines as they are when it is picked.
  const atOf = useCallback(
    (row: PickRow<Candidate, Pickable>) =>
      pickRows(candidates, lines().map(held)).find(({ key }) => key === row.key)?.at ?? 0,
    [candidates, lines, held],
  );
  const start = useCallback(
    (row: PickRow<Candidate, Pickable>, typed: Partial<Line>) => {
      if (row.candidate !== undefined) {
        picks.pick(atOf(row), { ...started(row.candidate), ...typed });
      }
    },
    [picks, atOf, started],
  );
  const pick = useCallback(
    (row: PickRow<Candidate, Pickable>) => {
      if (row.candidate !== undefined) {
        picks.pick(atOf(row), checked(row.candidate));
      }
    },
    [picks, atOf, checked],
  );
  const unpick = useCallback(
    (_row: PickRow<Candidate, Pickable>, line: number) => {
      picks.unpick(line);
    },
    [picks],
  );
  /** Picks every row, leaving the lines already there as they are. */
  const pickAll = useCallback(() => {
    // Inserted rather than put anew, so what is said of the lines already there moves with them:
    // the new lines go in by the runs of rows that stand together.
    const runs: { at: number; lines: Line[] }[] = [];
    let before = 0;
    for (const row of pickRows(candidates, lines().map(held))) {
      if (row.line === undefined) {
        if (row.candidate === undefined || canPick?.(row.candidate) === false) {
          continue;
        }
        const run = runs.at(-1);
        if (run !== undefined && run.at + run.lines.length === before) {
          run.lines.push(checked(row.candidate));
        } else {
          runs.push({ at: before, lines: [checked(row.candidate)] });
        }
      }
      before += 1;
    }
    for (const run of runs) {
      picks.pick(run.at, run.lines);
    }
  }, [candidates, lines, held, checked, picks, canPick]);
  const unpickAll = useCallback(() => {
    picks.clear();
  }, [picks]);
  return { rows, start, pick, unpick, pickAll, unpickAll };
}
