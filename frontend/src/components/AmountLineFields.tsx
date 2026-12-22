import { Select } from 'antd';
import type { Control } from 'react-hook-form';

import type { Currency, JournalSide } from '../lib/api/client';
import { type AmountLinedValues, type Ref, journalSides, linePath } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { NumberInput, RefSelect } from './DocumentFormFields';
import { FormField } from './FormField';

const { inLine } = messages.documentForm;

/** The labels of the fields of an amount line, from its document's own messages. */
export interface AmountLineText {
  accountLabel: string;
  sideLabel: string;
  side: Record<JournalSide, string>;
  amountLabel: string;
  costCenterLabel: string;
}

interface AmountLineFieldsProps {
  /** The document's control, seen as only its amount lines (documentForm.amountLinesControl). */
  control: Control<AmountLinedValues>;
  idPrefix: string;
  /** The line's 0-based place in the form's lines. */
  index: number;
  currency: Currency;
  accounts: readonly Ref[];
  costCenters: readonly Ref[];
  text: AmountLineText;
}

/**
 * What every document that posts amounts to Accounts asks of a line: its Akun, Sisi, Nominal
 * and Pusat Biaya. A document adds its own text after them.
 */
export function AmountLineFields({
  control,
  idPrefix,
  index,
  currency,
  accounts,
  costCenters,
  text,
}: AmountLineFieldsProps) {
  const no = index + 1;
  return (
    <>
      <RefSelect
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'account_id')}
        label={text.accountLabel}
        line={no}
        width={280}
        offered={accounts}
      />
      <FormField idPrefix={idPrefix} control={control} name={linePath(index, 'side')}>
        {(field, describedBy) => (
          <Select
            ref={field.ref}
            aria-label={inLine(text.sideLabel, no)}
            style={{ width: 110 }}
            options={journalSides.map((side) => ({ value: side, label: text.side[side] }))}
            value={field.value}
            onChange={field.onChange}
            {...describedBy}
          />
        )}
      </FormField>
      <NumberInput
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'amount')}
        label={text.amountLabel}
        line={no}
        width={180}
        format={(amount) => formatAmount(amount, currency.minor_unit)}
      />
      <RefSelect
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'cost_center_id')}
        label={text.costCenterLabel}
        line={no}
        width={220}
        offered={costCenters}
        clearable
      />
    </>
  );
}
