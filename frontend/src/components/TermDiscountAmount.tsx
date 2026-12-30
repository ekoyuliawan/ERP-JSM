import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';

import { PickAmount } from './PickAmount';

/** The fields of a picked row's line, and what the form does to its discount. */
interface PickedAmount<Values extends FieldValues, Name extends FieldPath<Values>> {
  /** The amount this isian holds. */
  name: Name;
  discount: FieldPath<Values>;
  /** The bill or invoice the line pays. */
  document: FieldPath<Values>;
  /** Marks the discount as typed by the User, or not. */
  setOwn: (own: boolean) => void;
  /** Fills or empties the discount by what the line's amounts now pay. */
  judge: () => void;
}

interface TermDiscountAmountProps<Values extends FieldValues, Name extends FieldPath<Values>> {
  form: UseFormReturn<Values>;
  idPrefix: string;
  label: string;
  no: number;
  required: boolean;
  minorUnit: number;
  isDiscount: boolean;
  /** None while the row is not picked. */
  picked: PickedAmount<Values, Name> | undefined;
  /** Picks the row with what was typed; a discount typed is the User's own from the start. */
  onStart: (typed: string, mark: { own_discount?: true }) => void;
  onTyped?: (() => void) | undefined;
}

/**
 * An amount of a row whose bill may earn a term discount. A discount typed is the User's own until
 * it is left back at what the saved Draf holds; leaving any other amount has the discount judged.
 */
export function TermDiscountAmount<Values extends FieldValues, Name extends FieldPath<Values>>({
  form,
  isDiscount,
  picked,
  onStart,
  onTyped,
  ...amount
}: TermDiscountAmountProps<Values, Name>) {
  return (
    <PickAmount
      {...amount}
      control={form.control}
      name={picked?.name}
      onStart={(typed) => {
        onStart(typed, isDiscount ? { own_discount: true } : {});
      }}
      onTyped={() => {
        onTyped?.();
        if (isDiscount) {
          picked?.setOwn(true);
        }
      }}
      onLeft={() => {
        if (picked === undefined) {
          return;
        }
        if (!isDiscount) {
          picked.judge();
        } else if (
          !form.getFieldState(picked.discount).isDirty &&
          !form.getFieldState(picked.document).isDirty
        ) {
          picked.setOwn(false);
        }
      }}
    />
  );
}
