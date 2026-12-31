import type { Control } from 'react-hook-form';

import type { RecordStatus } from './recordSearch';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The list a record's page was opened from, as it was filtered, which leads back to it. */
    listSearch?: { page: number; status: RecordStatus; q?: string; sort: string } | undefined;
  }
}

/** The form values of every master: its status, and its code if it has one, beside its own fields. */
export interface MasterValues {
  code?: string;
  is_active: boolean;
}

/** The two fields the module binds itself. */
interface SharedValues {
  code: string;
  is_active: boolean;
}

/**
 * The control of a master's form, seen as only its code and status, so the module can bind
 * the two fields every master has. Control is invariant in its values, but these two fields
 * have the same type in every master's values.
 */
export function codeAndStatusControl<Values extends MasterValues>(
  control: Control<Values>,
): Control<SharedValues> {
  return control as unknown as Control<SharedValues>;
}

/** The same for a form on a page, which also binds the name that stands beside the code. */
export function pageControl<Values extends MasterValues & { name: string }>(
  control: Control<Values>,
): Control<SharedValues & { name: string }> {
  return control as unknown as Control<SharedValues & { name: string }>;
}

/**
 * What a form offers, plus what the record holds when the offer lacks it: deactivated since, or
 * not loaded yet. An edit then shows its current choice instead of a bare id.
 */
export function withHeld<Ref extends { id: string }>(
  offered: readonly Ref[] | undefined,
  held: Ref | undefined,
): Ref[] {
  const refs = offered ?? [];
  return held === undefined || refs.some(({ id }) => id === held.id) ? [...refs] : [...refs, held];
}
