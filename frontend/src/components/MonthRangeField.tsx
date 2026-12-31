import { type Control, type FieldPathByValue, type FieldValues } from 'react-hook-form';

import { useController } from '../lib/formController';
import { DateInput } from './DateInput';
import styles from './DateFilter.module.css';
import { RangeBox } from './RangeBox';

interface MonthEnd<Name> {
  name: Name;
  /** Names the input, whose box shows the label of both. */
  label: string;
  placeholder: string;
}

interface MonthRangeFieldProps<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
> {
  control: Control<Values>;
  /** Makes the inputs' ids unique on the page, e.g. "sales-invoice". */
  idPrefix: string;
  label: string;
  from: MonthEnd<Name>;
  to: MonthEnd<Name>;
}

/**
 * The first and last month of a period as one isian, under one label. Each end is checked against
 * the other, so a change of one checks both again.
 */
export function MonthRangeField<
  Values extends FieldValues,
  Name extends FieldPathByValue<Values, string>,
>({ control, idPrefix, label, from, to }: MonthRangeFieldProps<Values, Name>) {
  const start = useMonthEnd(control, idPrefix, from, to.name);
  const end = useMonthEnd(control, idPrefix, to, from.name);
  const ends = [start, end];
  const helpId = `${start.id}-help`;
  return (
    <RangeBox
      label={label}
      htmlFor={start.id}
      helpId={helpId}
      messages={ends.map(({ error }) => error)}
      ends={ends.map(({ id, field, end: { label: name, placeholder }, error }, index) => ({
        id,
        className: styles.monthEnd,
        input: (
          <DateInput
            ref={field.ref}
            id={id}
            picker="month"
            variant="borderless"
            aria-label={name}
            placeholder={placeholder}
            // One calendar mark for the box, at its end.
            {...(index === 0 && { suffix: null })}
            value={field.value}
            onChange={field.onChange}
            onBlur={field.onBlur}
            aria-invalid={error !== undefined}
            {...(error !== undefined && { 'aria-describedby': helpId, status: 'error' })}
          />
        ),
      }))}
    />
  );
}

function useMonthEnd<Values extends FieldValues, Name extends FieldPathByValue<Values, string>>(
  control: Control<Values>,
  idPrefix: string,
  end: MonthEnd<Name>,
  other: Name,
) {
  const { field, fieldState } = useController({
    control,
    name: end.name,
    rules: { deps: [other] },
  });
  return { id: `${idPrefix}-${end.name}`, field, end, error: fieldState.error?.message };
}
