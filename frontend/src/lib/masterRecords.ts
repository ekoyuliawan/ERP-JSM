import type { Control } from 'react-hook-form';

/** The form values of every master: its code and status beside its own fields. */
export interface MasterValues {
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
): Control<MasterValues> {
  return control as unknown as Control<MasterValues>;
}
