import { Form } from 'antd';

import { messages } from '../lib/messages';
import { accountPopupWidth, filterPopupWidth } from '../theme';
import { type SelectChoice, SelectInput } from './SelectInput';

interface ChoiceFilterProps {
  id: string;
  label: string;
  value: string;
  options: SelectChoice<string>[];
  onChange: (value: string) => void;
  /** For choices of the User's own, which may be many and long. */
  searchable?: boolean;
  loading?: boolean;
  /** How wide its choices open, where they are longer than most. */
  popupWidth?: number;
}

/** A filter that takes one of a list of choices, in a panel of filters. */
export function ChoiceFilter({
  id,
  label,
  value,
  options,
  onChange,
  searchable = false,
  loading = false,
  popupWidth = filterPopupWidth,
}: ChoiceFilterProps) {
  return (
    <Form.Item label={label} htmlFor={id}>
      <SelectInput
        id={id}
        aria-label={label}
        // Wider than the isian, for a long name. A number keeps the list virtual, false would not.
        popupMatchSelectWidth={popupWidth}
        // Room for every status and Pelunasan, none scrolled or cut off.
        listHeight={320}
        {...(searchable && { showSearch: { optionFilterProp: 'label' } })}
        loading={loading}
        value={value}
        options={options}
        onChange={onChange}
      />
    </Form.Item>
  );
}

/** A filter of a list that narrows it to one saved record, such as a Pelanggan. */
export interface RefFilter<Field extends string> {
  /** Makes the select's id unique on the page, e.g. "customer-payment-customer-filter". */
  id: string;
  label: string;
  /** The choice that lifts the filter. */
  all: string;
  /** The search key that holds the id of the record chosen. */
  field: Field;
  /** Undefined until they have arrived. */
  choices: readonly { id: string; code: string; name: string }[] | undefined;
}

interface RefFilterSelectProps {
  filter: RefFilter<string>;
  value: string;
  onChange: (id: string) => void;
}

/** One such filter, searchable, with the record shown as its code and name. */
export function RefFilterSelect({ filter, value, onChange }: RefFilterSelectProps) {
  return (
    <ChoiceFilter
      id={filter.id}
      label={filter.label}
      searchable
      loading={filter.choices === undefined}
      // A record by its code and name, as long as among the choices of a form (#806).
      popupWidth={accountPopupWidth}
      value={value}
      options={[
        { value: '', label: filter.all },
        ...(filter.choices ?? []).map(({ id, code, name }) => ({
          value: id,
          label: messages.documentForm.refLabel(code, name),
        })),
      ]}
      onChange={onChange}
    />
  );
}

/** What a record filtered on is called where there is room for its name alone. */
export function refFilterValue({ choices }: RefFilter<string>, id: string): string {
  return choices === undefined
    ? messages.documentList.loadingChoice
    : (choices.find((choice) => choice.id === id)?.name ?? messages.unknownChoice);
}
