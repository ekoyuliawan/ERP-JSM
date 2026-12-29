import { useState } from 'react';

/** The rows chosen on the page shown; `of` names what that page is, and a new one chooses none. */
export function useListSelection<Row extends { id: string }>(of: string, rows: readonly Row[]) {
  const [chosen, setChosen] = useState<{ of: string; ids: readonly string[] }>({ of, ids: [] });
  if (chosen.of !== of) {
    setChosen({ of, ids: [] });
  }
  // A row that left the page, such as one posted by someone else, is no longer chosen.
  const selected = chosen.of === of ? rows.filter(({ id }) => chosen.ids.includes(id)) : [];
  return {
    selected,
    keys: selected.map(({ id }) => id),
    choose: (ids: readonly string[]) => {
      setChosen({ of, ids });
    },
    /** Unchooses those, and only those: what was ticked since stays, on this page or another. */
    drop: (ids: readonly string[]) => {
      setChosen((now) => ({ of: now.of, ids: now.ids.filter((id) => !ids.includes(id)) }));
    },
  };
}
