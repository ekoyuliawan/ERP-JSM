import { Form, Flex, Typography } from 'antd';
import {
  type Control,
  type FieldPathByValue,
  type FieldValues,
  useController,
} from 'react-hook-form';

import { DateInput } from './DateInput';
import styles from './DateFilter.module.css';
import invalidFocus from './InvalidFocus.module.css';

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
  const invalid = ends.some(({ error }) => error !== undefined);
  return (
    <Form.Item label={label} htmlFor={start.id}>
      <Flex
        align="center"
        gap="small"
        className={`${styles.ends ?? ''} ${invalidFocus.range ?? ''}`}
        data-invalid={invalid}
        // The box draws the one edge around both inputs, so it is marked and they are not.
        data-marks-invalid
      >
        {ends.map(({ id, field, end: { label: name, placeholder }, error, helpId }, index) => (
          <div key={id} className={styles.monthEnd}>
            <DateInput
              ref={field.ref}
              id={id}
              picker="month"
              variant="borderless"
              aria-label={name}
              placeholder={placeholder}
              // One calendar mark for the box, at its end.
              {...(index === 0 && { suffixIcon: null })}
              value={field.value}
              onChange={field.onChange}
              onBlur={field.onBlur}
              aria-invalid={error !== undefined}
              {...(error !== undefined && { 'aria-describedby': helpId, status: 'error' })}
            />
          </div>
        ))}
      </Flex>
      {ends.map(
        ({ helpId, error }) =>
          error !== undefined && (
            <Typography.Text
              key={helpId}
              id={helpId}
              type="danger"
              className={styles.message ?? ''}
            >
              {error}
            </Typography.Text>
          ),
      )}
    </Form.Item>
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
  const id = `${idPrefix}-${end.name}`;
  return { id, helpId: `${id}-help`, field, end, error: fieldState.error?.message };
}
