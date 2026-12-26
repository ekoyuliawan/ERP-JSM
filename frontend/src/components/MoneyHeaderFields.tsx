import { Col } from 'antd';
import type { ReactNode } from 'react';
import type { Control } from 'react-hook-form';

import type { MoneyHeaderValues } from '../lib/documentForm';
import { DateField } from './DocumentFormFields';
import { TextField } from './TextField';

interface MoneyHeaderFieldsProps {
  control: Control<MoneyHeaderValues>;
  idPrefix: string;
  text: { dateLabel: string; referenceLabel: string; notesLabel: string };
  /** The one field beside the date: the Nominal, or who the money went to or came from. */
  beside: ReactNode;
  /**
   * The width of Catatan: half beside Referensi, a row of its own, or 6 to share the date's row
   * with Referensi, which lifts what is under the header.
   */
  notesSpan: 6 | 12 | 24;
}

/**
 * Tanggal, one field beside it, then Referensi and Catatan: what the header of every document that
 * moves money asks, inside HeaderFields.
 */
export function MoneyHeaderFields({
  control,
  idPrefix,
  text,
  beside,
  notesSpan,
}: MoneyHeaderFieldsProps) {
  return (
    <>
      <Col span={6}>
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="document_date"
          label={text.dateLabel}
          id={`${idPrefix}-date`}
          required
        />
      </Col>
      <Col span={6}>{beside}</Col>
      <Col span={notesSpan === 6 ? 6 : 12}>
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="reference"
          label={text.referenceLabel}
        />
      </Col>
      <Col span={notesSpan}>
        <TextField
          control={control}
          idPrefix={idPrefix}
          name="notes"
          label={text.notesLabel}
          multiline
        />
      </Col>
    </>
  );
}
