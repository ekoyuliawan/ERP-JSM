import { Input, Select } from 'antd';
import { createContext, useContext } from 'react';
import type { Control, FieldPath, FieldValues } from 'react-hook-form';

import { type Ref, refChoices } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { parseAmount } from '../lib/money';
import { DateInput } from './DateInput';
import { FormField } from './FormField';

function nameOf(label: string, line: number | undefined): string {
  return line === undefined ? label : messages.documentForm.inLine(label, line);
}

/** The refs the Draf behind the fields holds, by id; none on a new document not yet saved. */
export const HeldRefs = createContext<Map<string, Ref>>(new Map());

interface DocumentFieldProps<Values extends FieldValues, Name extends FieldPath<Values>> {
  control: Control<Values>;
  name: Name;
  idPrefix: string;
  /** Names the input, and shows in it while it is empty. */
  label: string;
  /** The 1-based line the field belongs to, which its accessible name adds: "Akun baris 2". */
  line?: number;
  width: number;
  /** For a header field: the input's id, which its visible label points to. */
  id?: string;
}

interface RefSelectProps<
  Values extends FieldValues,
  Name extends FieldPath<Values>,
> extends DocumentFieldProps<Values, Name> {
  offered: readonly Ref[];
  /** Shown while nothing is chosen; the label when left out. */
  placeholder?: string;
  /** Whether the field may be left empty, e.g. a line's Pusat Biaya. */
  clearable?: boolean;
  /** Called with the id chosen, after the field takes it. */
  onChosen?: (id: string) => void;
}

/**
 * A choice of master record by id. The ref the Draf already holds stays shown after it is
 * deactivated, without being offered to any other field.
 */
export function RefSelect<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  width,
  id,
  offered,
  placeholder,
  clearable = false,
  onChosen,
}: RefSelectProps<Values, Name>) {
  const held = useContext(HeldRefs);
  return (
    <FormField
      control={control}
      name={name}
      idPrefix={idPrefix}
      {...(id === undefined ? {} : { id, label })}
    >
      {(field, describedBy) => (
        <Select
          ref={field.ref}
          {...(id === undefined ? {} : { id })}
          aria-label={nameOf(label, line)}
          placeholder={placeholder ?? label}
          style={{ width }}
          allowClear={clearable}
          showSearch={{ optionFilterProp: 'label' }}
          options={refChoices(offered, held, field.value)}
          value={field.value === '' ? undefined : field.value}
          onChange={(value?: string) => {
            field.onChange(value ?? '');
            onChosen?.(value ?? '');
          }}
          onBlur={field.onBlur}
          {...describedBy}
        />
      )}
    </FormField>
  );
}

interface NumberInputProps<
  Values extends FieldValues,
  Name extends FieldPath<Values>,
> extends DocumentFieldProps<Values, Name> {
  /** How a typed number shows once the field is left, e.g. formatAmount at the minor unit. */
  format: (decimal: string) => string;
}

/** A number typed in id-ID form and shown back formatted once left: "1500000,5" → "1.500.000,50". */
export function NumberInput<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  width,
  id,
  format,
}: NumberInputProps<Values, Name>) {
  return (
    <FormField
      control={control}
      name={name}
      idPrefix={idPrefix}
      {...(id === undefined ? {} : { id, label })}
    >
      {(field, describedBy) => (
        <Input
          ref={field.ref}
          {...(id === undefined ? {} : { id })}
          aria-label={nameOf(label, line)}
          placeholder={label}
          style={{ width, textAlign: 'right' }}
          inputMode="decimal"
          value={field.value}
          onChange={field.onChange}
          onBlur={() => {
            const number = parseAmount(field.value);
            if (number !== null) {
              field.onChange(format(number));
            }
            field.onBlur();
          }}
          {...describedBy}
        />
      )}
    </FormField>
  );
}

interface DateFieldProps<Values extends FieldValues, Name extends FieldPath<Values>> {
  control: Control<Values>;
  name: Name;
  idPrefix: string;
  label: string;
  id: string;
  /** Called with the date typed, after the field takes it. */
  onChanged?: (date: string) => void;
}

/** A header date of a document, e.g. its tanggal faktur. */
export function DateField<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  id,
  onChanged,
}: DateFieldProps<Values, Name>) {
  return (
    <FormField control={control} name={name} idPrefix={idPrefix} label={label} id={id}>
      {(field, describedBy) => (
        <DateInput
          ref={field.ref}
          id={id}
          style={{ width: '100%' }}
          value={field.value}
          onChange={(date) => {
            field.onChange(date);
            onChanged?.(date);
          }}
          onBlur={field.onBlur}
          {...describedBy}
        />
      )}
    </FormField>
  );
}

/** A line's own date, e.g. the tanggal faktur lama. */
export function LineDate<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  width,
}: DocumentFieldProps<Values, Name>) {
  return (
    <FormField control={control} name={name} idPrefix={idPrefix}>
      {(field, describedBy) => (
        <DateInput
          ref={field.ref}
          aria-label={nameOf(label, line)}
          placeholder={label}
          style={{ width }}
          value={field.value}
          onChange={field.onChange}
          onBlur={field.onBlur}
          {...describedBy}
        />
      )}
    </FormField>
  );
}

/** A line's own text, e.g. its memo or description. */
export function LineText<Values extends FieldValues, Name extends FieldPath<Values>>({
  control,
  name,
  idPrefix,
  label,
  line,
  width,
}: DocumentFieldProps<Values, Name>) {
  return (
    <FormField control={control} name={name} idPrefix={idPrefix}>
      {(field, describedBy) => (
        <Input
          ref={field.ref}
          aria-label={nameOf(label, line)}
          placeholder={label}
          style={{ width }}
          value={field.value}
          onChange={field.onChange}
          onBlur={field.onBlur}
          {...describedBy}
        />
      )}
    </FormField>
  );
}
