import { Button, Checkbox, Flex, Input, Typography, theme } from 'antd';
import { type Control, Controller, type FieldPath, useWatch } from 'react-hook-form';

import type { APBillValues } from '../lib/apBillForm';
import { typedTax } from '../lib/apBillForm';
import { linePath } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, parseAmount } from '../lib/money';
import { FormField } from './FormField';
import { SettledWarning } from './SettledWarning';

const text = messages.apBills;
const { inLine } = messages.documentForm;

interface TaxFieldProps {
  control: Control<APBillValues>;
  name: FieldPath<APBillValues> & `lines.${number}.${'ppn_amount' | 'pph23_amount'}`;
  idPrefix: string;
  /** The line's 1-based number. */
  line: number;
  label: string;
  /** What the Kode Pajak gives the line, which the field holds until the User types another. */
  computed: string;
  minorUnit: number;
  restoreLabel: string;
  differs: (computed: string) => string;
  onRestore: () => void;
}

/**
 * One tax of a line, worked out until the User makes it something else. A figure that differs from
 * the computation says what that is, and can be put back to it; nothing is refused for it.
 */
function TaxField({
  control,
  name,
  idPrefix,
  line,
  label,
  computed,
  minorUnit,
  restoreLabel,
  differs,
  onRestore,
}: TaxFieldProps) {
  const { token } = theme.useToken();
  const raw = useWatch({ control, name });
  const format = (amount: string) => formatAmount(amount, minorUnit);
  const typed = typedTax(typeof raw === 'string' ? raw : null);
  const isChanged = typed !== null && compareAmounts(typed, computed) !== 0;
  return (
    <Flex align="start" gap={token.marginXS}>
      <Typography.Text type="secondary" style={{ lineHeight: `${String(token.controlHeight)}px` }}>
        {label}
      </Typography.Text>
      <FormField control={control} name={name} idPrefix={idPrefix}>
        {(field, describedBy) => (
          <Input
            ref={field.ref}
            variant="outlined"
            aria-label={inLine(label, line)}
            style={{ width: 'var(--ant-amount-column-width)', textAlign: 'right' }}
            inputMode="decimal"
            value={typeof raw === 'string' ? raw : format(computed)}
            onChange={field.onChange}
            onBlur={() => {
              const parsed = parseAmount(field.value);
              // Left empty, or as worked out, it follows the computation again.
              if (field.value.trim() === '' || (parsed !== null && parsed === computed)) {
                field.onChange(null);
              } else if (parsed !== null) {
                field.onChange(format(parsed));
              }
              field.onBlur();
            }}
            {...describedBy}
          />
        )}
      </FormField>
      <div style={{ lineHeight: `${String(token.controlHeight)}px` }}>
        <SettledWarning type="warning" message={isChanged ? differs(format(computed)) : null} />
      </div>
      {isChanged && (
        <Button type="link" aria-label={inLine(restoreLabel, line)} onClick={onRestore}>
          {restoreLabel}
        </Button>
      )}
    </Flex>
  );
}

interface LineTaxFieldsProps {
  control: Control<APBillValues>;
  idPrefix: string;
  /** The line's 0-based place in the form's lines. */
  index: number;
  /** What the Kode Pajak gives the line; null while it has none or its amount is not known. */
  computed: { ppn: string; pph23: string } | null;
  /** Which of the two taxes the line's Kode Pajak bears. */
  bears: { ppn: boolean; pph23: boolean };
  /** Whether the Vendor is a person, whose PPh is commonly 21 rather than 23. */
  isIndividual: boolean;
  minorUnit: number;
  onRestore: (field: 'ppn_amount' | 'pph23_amount') => void;
}

/** The taxes of a priced line, as the User may make them follow Faktur Pajak and Coretax. */
export function LineTaxFields({
  control,
  idPrefix,
  index,
  computed,
  bears,
  isIndividual,
  minorUnit,
  onRestore,
}: LineTaxFieldsProps) {
  const { token } = theme.useToken();
  const line = index + 1;
  const pph23 = useWatch({ control, name: linePath(index, 'pph23_amount') });
  const withheld =
    computed !== null && bears.pph23
      ? (typedTax(typeof pph23 === 'string' ? pph23 : null) ?? computed.pph23)
      : '0';
  return (
    <Flex align="start" gap={token.marginLG} wrap>
      {computed !== null && bears.ppn && (
        <>
          <TaxField
            control={control}
            name={linePath(index, 'ppn_amount')}
            idPrefix={idPrefix}
            line={line}
            label={text.ppnLabel}
            computed={computed.ppn}
            minorUnit={minorUnit}
            restoreLabel={text.restorePpn}
            differs={text.ppnDiffers}
            onRestore={() => {
              onRestore('ppn_amount');
            }}
          />
          <Controller
            control={control}
            name={linePath(index, 'ppn_creditable')}
            render={({ field }) => (
              <Checkbox
                ref={field.ref}
                checked={field.value}
                style={{ lineHeight: `${String(token.controlHeight)}px` }}
                aria-label={inLine(text.ppnCreditableLabel, line)}
                onChange={(event) => {
                  field.onChange(event.target.checked);
                }}
              >
                {text.ppnCreditableLabel}
              </Checkbox>
            )}
          />
        </>
      )}
      {computed !== null && bears.pph23 && (
        <TaxField
          control={control}
          name={linePath(index, 'pph23_amount')}
          idPrefix={idPrefix}
          line={line}
          label={text.pph23Label}
          computed={computed.pph23}
          minorUnit={minorUnit}
          restoreLabel={text.restorePph23}
          differs={text.pph23Differs}
          onRestore={() => {
            onRestore('pph23_amount');
          }}
        />
      )}
      <SettledWarning
        type="warning"
        message={isIndividual && compareAmounts(withheld, '0') > 0 ? text.pph23Individual : null}
      />
    </Flex>
  );
}
