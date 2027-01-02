import { Button, Checkbox, Flex, Input, type InputRef, Tooltip, Typography, theme } from 'antd';
import { useRef, useState } from 'react';
import { type Control, type FieldPath } from 'react-hook-form';

import {
  type TaxField as TaxName,
  type TaxedLine,
  type TaxFormValues,
  heldTax,
  lineValue,
  taxPath,
  typedTax,
} from '../lib/billForm';
import { useRecheckTaxes } from '../hooks/useRecheckTaxes';
import { Controller } from '../lib/formController';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, parseAmount } from '../lib/money';
import { FormField } from './FormField';
import { SettledWarning } from './SettledWarning';

const text = messages.apBills;
const { inLine } = messages.documentForm;

/** A field's name as said of line `line`; as it is where there are no lines. */
function named(label: string, line: number | undefined) {
  return line === undefined ? label : inLine(label, line);
}

interface TaxInputProps {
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
}

/** One tax of a line, worked out until the User makes it something else. */
function TaxInput({
  control,
  name,
  held,
  onType,
  idPrefix,
  line,
  label,
  computed,
  minorUnit,
}: TaxInputProps) {
  const { token } = theme.useToken();
  const format = (amount: string) => formatAmount(amount, minorUnit);
  // An amount the isian cuts is said whole over it, as a cell of the lines says its own (#667). A
  // tooltip, as the lane clips what is drawn out of it.
  const input = useRef<InputRef>(null);
  const [saysWhole, setSaysWhole] = useState(false);
  const isCut = () => {
    const element = input.current?.input;
    return element !== null && element !== undefined && element.scrollWidth > element.clientWidth;
  };
  return (
    <Flex align="start" gap={token.marginXS}>
      <Typography.Text type="secondary" style={{ lineHeight: `${String(token.controlHeight)}px` }}>
        {label}
      </Typography.Text>
      <FormField control={control} name={name} idPrefix={idPrefix} ownOnly>
        {(field, describedBy) => (
          <Tooltip
            title={held ?? format(computed)}
            placement="topRight"
            trigger={['focus', 'hover']}
            open={saysWhole}
            onOpenChange={(open) => {
              // The pointer passing over an isian in use does not take it away; Escape does, below.
              const inUse = input.current?.input === document.activeElement;
              setSaysWhole((open || (saysWhole && inUse)) && isCut());
            }}
          >
            <Input
              ref={(element) => {
                input.current = element;
                field.ref(element);
              }}
              variant="outlined"
              aria-label={named(label, line)}
              // Outside the lines' own columns, with a box around it: 13 digits need a field's width.
              style={{ width: 'var(--ant-field-amount-width)', textAlign: 'right' }}
              inputMode="decimal"
              value={held ?? format(computed)}
              onChange={(event) => {
                onType();
                // Typed in, what was said is no longer what it holds.
                setSaysWhole(false);
                field.onChange(event);
              }}
              onKeyDown={({ key }) => {
                if (key === 'Escape') {
                  setSaysWhole(false);
                }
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
          </Tooltip>
        )}
      </FormField>
    </Flex>
  );
}

interface TaxDifferenceProps {
  held: string | null;
  computed: string;
  line: number | undefined;
  minorUnit: number;
  restoreLabel: string;
  differs: (computed: string) => string;
  onRestore: () => void;
}

/** Whether a tax was made something other than what the computation gives. */
function differsFrom(held: string | null, computed: string): boolean {
  const typed = typedTax(held);
  return typed !== null && compareAmounts(typed, computed) !== 0;
}

/**
 * Under a tax that differs from the computation: what that is, and the way back to it. Nothing is
 * refused for it.
 */
function TaxDifference({
  held,
  computed,
  line,
  minorUnit,
  restoreLabel,
  differs,
  onRestore,
}: TaxDifferenceProps) {
  const isChanged = differsFrom(held, computed);
  const { token } = theme.useToken();
  return (
    <Flex align="center" gap={token.marginXS}>
      <SettledWarning
        type="warning"
        message={isChanged ? differs(formatAmount(computed, minorUnit)) : null}
      />
      {isChanged && (
        <Button type="link" size="small" aria-label={named(restoreLabel, line)} onClick={onRestore}>
          {text.restore}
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
  onRecheck: (field: TaxName) => void;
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
  onRecheck,
}: LineTaxFieldsProps) {
  const { token } = theme.useToken();
  useRecheckTaxes(lineValue(values), onRecheck);
  const line = index === undefined ? undefined : index + 1;
  const held = {
    ppn: heldTax(values, 'ppn_amount'),
    pph23: heldTax(values, 'pph23_amount'),
  };
  const withheld =
    computed !== null && bears.pph23 ? (typedTax(held.pph23) ?? computed.pph23) : '0';
  const showsPpn = computed !== null && bears.ppn;
  const showsPph23 = computed !== null && bears.pph23;
  const warnsIndividual = isIndividual && compareAmounts(withheld, '0') > 0;
  // All three things that can be said of the taxes take the lane a line more.
  const isCrowded =
    showsPpn &&
    differsFrom(held.ppn, computed.ppn) &&
    showsPph23 &&
    differsFrom(held.pph23, computed.pph23) &&
    warnsIndividual;
  // What is typed comes first, then what differs from the computation: beside it from 1680px, and
  // in a lane below that on a line of its own (LineGrid.module.css).
  return (
    <Flex
      align="center"
      gap={`0 ${String(token.marginLG)}px`}
      wrap
      data-crowded={isCrowded || undefined}
    >
      <Flex align="start" gap={token.marginLG} wrap>
        {showsPpn && (
          <>
            <TaxInput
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
        {showsPph23 && (
          <TaxInput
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
          />
        )}
      </Flex>
      <Flex
        align="center"
        gap={`${String(token.marginXXS)}px ${String(token.marginLG)}px`}
        wrap
        data-tax-said
      >
        {showsPpn && (
          <TaxDifference
            held={held.ppn}
            computed={computed.ppn}
            line={line}
            minorUnit={minorUnit}
            restoreLabel={text.restorePpn}
            differs={text.ppnDiffers}
            onRestore={() => {
              onRestore('ppn_amount');
            }}
          />
        )}
        {showsPph23 && (
          <TaxDifference
            held={held.pph23}
            computed={computed.pph23}
            line={line}
            minorUnit={minorUnit}
            restoreLabel={text.restorePph23}
            differs={text.pph23Differs}
            onRestore={() => {
              onRestore('pph23_amount');
            }}
          />
        )}
        <SettledWarning type="warning" message={warnsIndividual ? text.pph23Individual : null} />
      </Flex>
    </Flex>
  );
}
