import { Form } from 'antd';

import { type DocumentSearch, type TextFilter, filterChange } from '../lib/documentSearch';
import { messages } from '../lib/messages';
import { filterPopupWidth } from '../theme';

import styles from './FilterRow.module.css';
import type { DocumentFiltersProps } from './DocumentListPage';
import { SelectInput } from './SelectInput';

/** A filter of a document list that narrows it to one saved record, such as a Pelanggan. */
export interface RefFilter<Search> {
  /** Makes the select's id unique on the page, e.g. "customer-payment-customer-filter". */
  id: string;
  label: string;
  /** The choice that lifts the filter. */
  all: string;
  /** The search key that holds the id of the record chosen. */
  field: TextFilter<Search>;
  choices: readonly { id: string; code: string; name: string }[];
}

/** One such filter, searchable, with the record shown as its code and name. */
export function RefFilterSelect<Search extends DocumentSearch>({
  filter,
  search,
  onSearch,
}: DocumentFiltersProps<Search> & { filter: RefFilter<Search> }) {
  return (
    <Form.Item label={filter.label} htmlFor={filter.id}>
      <SelectInput
        id={filter.id}
        aria-label={filter.label}
        className={styles.ref ?? ''}
        // Wider than the isian, for a long name. A number keeps the list virtual, false would not.
        popupMatchSelectWidth={filterPopupWidth}
        showSearch={{ optionFilterProp: 'label' }}
        // TextFilter says the key holds text, which TypeScript cannot see through the generic.
        value={String(search[filter.field])}
        options={[
          { value: '', label: filter.all },
          ...filter.choices.map(({ id, code, name }) => ({
            value: id,
            label: messages.documentForm.refLabel(code, name),
          })),
        ]}
        onChange={(chosen: string) => {
          onSearch(filterChange<Search>(filter.field, chosen));
        }}
      />
    </Form.Item>
  );
}
