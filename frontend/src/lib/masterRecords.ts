import type { Control } from 'react-hook-form';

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
