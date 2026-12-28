import { Form, Input } from 'antd';
import { useState } from 'react';

import { useInvoiceHandoverFilterOptions } from '../hooks/useInvoiceHandovers';
import {
  type InvoiceHandoverSearch,
  handoverFilterCount,
  handoverStatuses,
  invoiceHandoverSearchDefaults,
} from '../lib/invoiceHandover';
import { messages } from '../lib/messages';
import { filterPopupWidth } from '../theme';
import { ActiveFilters } from './ActiveFilters';
import { DateRangeFilter } from './DateFilter';
import { FilterRow } from './FilterRow';
import styles from './FilterRow.module.css';
import { SelectInput } from './SelectInput';

const text = messages.invoiceHandovers;

interface InvoiceHandoverFiltersProps {
  search: InvoiceHandoverSearch;
  onSearch: (change: Partial<InvoiceHandoverSearch>) => void;
}

/** Number, Pelanggan, Status and Tanggal penyerahan of the Tanda Terima list. */
export function InvoiceHandoverFilters({ search, onSearch }: InvoiceHandoverFiltersProps) {
  const options = useInvoiceHandoverFilterOptions();
  // Counts Hapus semua filter and the month presets, which also drop what the inputs hold.
  const [reset, setReset] = useState(0);
  const filter = onSearch;
  const count = handoverFilterCount(search);
  return (
    <FilterRow>
      <Form.Item label={text.searchNumberLabel} htmlFor="invoice-handover-number">
        <Input.Search
          // A new URL, such as the browser's back button, resets what is typed to it.
          key={`${search.number}-${String(reset)}`}
          id="invoice-handover-number"
          placeholder={text.searchNumberPlaceholder}
          defaultValue={search.number}
          allowClear
          className={styles.search ?? ''}
          onSearch={(typed) => {
            filter({ number: typed.trim() });
          }}
        />
      </Form.Item>
      <Form.Item label={text.customerLabel} htmlFor="invoice-handover-customer">
        <SelectInput
          id="invoice-handover-customer"
          aria-label={text.customerLabel}
          className={styles.ref ?? ''}
          popupMatchSelectWidth={filterPopupWidth}
          showSearch={{ optionFilterProp: 'label' }}
          loading={options.isPending}
          value={search.customer_id}
          options={[
            { value: '', label: text.allCustomers },
            ...(options.data?.customers ?? []).map(({ id, code, name }) => ({
              value: id,
              label: messages.documentForm.refLabel(code, name),
            })),
          ]}
          onChange={(customerId: string) => {
            filter({ customer_id: customerId });
          }}
        />
      </Form.Item>
      <Form.Item label={text.statusLabel} htmlFor="invoice-handover-status">
        <SelectInput
          id="invoice-handover-status"
          aria-label={text.statusLabel}
          className={styles.status ?? ''}
          popupMatchSelectWidth={false}
          value={search.status}
          options={[
            { value: '', label: text.allStatuses },
            ...handoverStatuses.map((status) => ({ value: status, label: text.status[status] })),
          ]}
          onChange={(status: InvoiceHandoverSearch['status']) => {
            filter({ status });
          }}
        />
      </Form.Item>
      <DateRangeFilter
        resetKey={String(reset)}
        label={text.handoverDateLabel}
        from={{
          id: 'invoice-handover-date-from',
          label: text.handoverDateFromLabel,
          placeholder: messages.documentForm.rangeFrom,
          value: search.date_from,
          onChange: (date) => {
            filter({ date_from: date });
          },
        }}
        to={{
          id: 'invoice-handover-date-to',
          label: text.handoverDateToLabel,
          placeholder: messages.documentForm.rangeTo,
          value: search.date_to,
          onChange: (date) => {
            filter({ date_to: date });
          },
        }}
        onRange={(from, to) => {
          setReset((times) => times + 1);
          filter({ date_from: from, date_to: to });
        }}
      />
      <ActiveFilters
        count={count}
        onClear={() => {
          setReset((times) => times + 1);
          filter(invoiceHandoverSearchDefaults);
        }}
      />
    </FilterRow>
  );
}
