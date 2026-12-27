import { Button, Checkbox, Flex, Input, Typography, theme } from 'antd';
import { type Control, Controller, type FieldPath, type FieldValues } from 'react-hook-form';

import { type TaxField as TaxName, type TaxedLine, heldTax, typedTax } from '../lib/billForm';
import { linePath } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, parseAmount } from '../lib/money';
import { FormField } from './FormField';
import { SettledWarning } from './SettledWarning';

const text = messages.apBills;
const { inLine } = messages.documentForm;

interface TaxValues {
  ppn_amount: string | null;
  pph23_amount: string | null;
  ppn_creditable: boolean;
}

/** A form as only its taxes: of one value, or of each of its lines. */
interface TaxFormValues extends TaxValues {
  lines: TaxValues[];
}

/**
 * The control of a form that holds taxes, seen as only those fields, so one component can draw
 * them. Like moneyHeaderControl, it only reads and writes those fields by path.
 */
export function taxControl<Values extends FieldValues>(
  control: Control<Values>,
): Control<TaxFormValues> {
  return control as unknown as Control<TaxFormValues>;
}

/** A tax's name in the form, on line `index` or, without one, on the one value. */
export function taxPath<Name extends keyof TaxValues>(index: number | undefined, field: Name) {
  return index === undefined ? field : linePath(index, field);
}

/** A field's name as said of line `line`; as it is where there are no lines. */
function named(label: string, line: number | undefined) {
  return line === undefined ? label : inLine(label, line);
}

interface TaxFieldProps {
  control: Control<TaxFormValues>;
  name: FieldPath<TaxFormValues> & (TaxName | `lines.${number}.${TaxName}`);
  /** What the User typed, while it still holds (heldTax); null shows the computation. */
  held: string | null;
  /** Said before the field takes what is typed, to hold it against the line as it is now. */
  onType: () => void;
  idPrefix: string;
  /** The line's 1-based number; none where there are no lines. */
  line: number | undefined;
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
  held,
  onType,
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
  const format = (amount: string) => formatAmount(amount, minorUnit);
  const typed = typedTax(held);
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
            aria-label={named(label, line)}
            style={{ width: 'var(--ant-amount-column-width)', textAlign: 'right' }}
            inputMode="decimal"
            value={held ?? format(computed)}
            onChange={(event) => {
              onType();
              field.onChange(event);
            }}
            onBlur={() => {
              if (held === null) {
                field.onBlur();
                return;
              }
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
        <Button type="link" aria-label={named(restoreLabel, line)} onClick={onRestore}>
          {restoreLabel}
        </Button>
      )}
    </Flex>
  );
}

interface LineTaxFieldsProps {
  control: Control<TaxFormValues>;
  idPrefix: string;
  /** The line's 0-based place in the form's lines; none where there are no lines. */
  index?: number;
  /** The priced value the taxes are of, as the form holds it now. */
  values: TaxedLine;
  /** What the Kode Pajak gives the line; null while it has none or its amount is not known. */
  computed: { ppn: string; pph23: string } | null;
  /** Which of the two taxes the line's Kode Pajak bears. */
  bears: { ppn: boolean; pph23: boolean };
  /** Whether the Vendor is a person, whose PPh is commonly 21 rather than 23. */
  isIndividual: boolean;
  minorUnit: number;
  onRestore: (field: TaxName) => void;
  onType: (field: TaxName) => void;
}

/** The taxes of a priced value, as the User may make them follow Faktur Pajak and Coretax. */
export function LineTaxFields({
  control,
  idPrefix,
  index,
  values,
  computed,
  bears,
  isIndividual,
  minorUnit,
  onRestore,
  onType,
}: LineTaxFieldsProps) {
  const { token } = theme.useToken();
  const line = index === undefined ? undefined : index + 1;
  const held = {
    ppn: heldTax(values, 'ppn_amount'),
    pph23: heldTax(values, 'pph23_amount'),
  };
  const withheld =
    computed !== null && bears.pph23 ? (typedTax(held.pph23) ?? computed.pph23) : '0';
  return (
    <Flex align="start" gap={token.marginLG} wrap>
      {computed !== null && bears.ppn && (
        <>
          <TaxField
            control={control}
            name={taxPath(index, 'ppn_amount')}
            held={held.ppn}
            onType={() => {
              onType('ppn_amount');
            }}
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
            name={taxPath(index, 'ppn_creditable')}
            render={({ field }) => (
              <Checkbox
                ref={field.ref}
                checked={field.value}
                style={{ lineHeight: `${String(token.controlHeight)}px` }}
                aria-label={named(text.ppnCreditableLabel, line)}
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
          name={taxPath(index, 'pph23_amount')}
          held={held.pph23}
          onType={() => {
            onType('pph23_amount');
          }}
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
