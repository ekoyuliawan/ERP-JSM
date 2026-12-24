import type { Control, UseFormReturn } from 'react-hook-form';

import type { Currency, JournalSide } from '../lib/api/client';
import {
  type AmountLinedValues,
  type Ref,
  amountLinesControl,
  journalSides,
  linePath,
} from '../lib/documentForm';
import { formatAmount } from '../lib/money';
import { ChoiceSelect, NumberInput, RefSelect } from './DocumentFormFields';
import type { LineColumn } from './LineGrid';

/** The labels of the fields of an amount line, from its document's own messages. */
export interface AmountLineText {
  accountLabel: string;
  sideLabel: string;
  side: Record<JournalSide, string>;
  amountLabel: string;
  costCenterLabel: string;
}

interface AmountFieldProps {
  /** The document's control, seen as only its amount lines (documentForm.amountLinesControl). */
  control: Control<AmountLinedValues>;
  idPrefix: string;
  /** The line's 0-based place in the form's lines. */
  index: number;
  width: number | '100%';
  text: AmountLineText;
  /** Whether to mark it; its schema refuses it empty either way. */
  required?: boolean;
}

function AccountField({
  accounts,
  index,
  text,
  ...field
}: AmountFieldProps & { accounts: readonly Ref[] }) {
  return (
    <RefSelect
      {...field}
      name={linePath(index, 'account_id')}
      label={text.accountLabel}
      line={index + 1}
      offered={accounts}
    />
  );
}

function SideField({ index, text, ...field }: AmountFieldProps) {
  return (
    <ChoiceSelect
      {...field}
      name={linePath(index, 'side')}
      label={text.sideLabel}
      line={index + 1}
      options={journalSides.map((side) => ({ value: side, label: text.side[side] }))}
    />
  );
}

function NominalField({
  currency,
  index,
  text,
  ...field
}: AmountFieldProps & { currency: Currency }) {
  return (
    <NumberInput
      {...field}
      name={linePath(index, 'amount')}
      label={text.amountLabel}
      line={index + 1}
      format={(amount) => formatAmount(amount, currency.minor_unit)}
    />
  );
}

function CostCenterField({
  costCenters,
  index,
  text,
  ...field
}: AmountFieldProps & { costCenters: readonly Ref[] }) {
  return (
    <RefSelect
      {...field}
      name={linePath(index, 'cost_center_id')}
      label={text.costCenterLabel}
      line={index + 1}
      shows="code"
      offered={costCenters}
      clearable
    />
  );
}

interface AmountLineFieldsProps {
  control: Control<AmountLinedValues>;
  idPrefix: string;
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
  currency,
  accounts,
  costCenters,
  ...field
}: AmountLineFieldsProps) {
  return (
    <>
      <AccountField {...field} width={280} accounts={accounts} />
      <SideField {...field} width={110} />
      <NominalField {...field} width={180} currency={currency} />
      <CostCenterField {...field} width={220} costCenters={costCenters} />
    </>
  );
}

/** What a cell of an amount line is given. */
export interface AmountCellProps<Values extends AmountLinedValues> {
  form: UseFormReturn<Values>;
  options: { accounts: readonly Ref[]; cost_centers: readonly Ref[] };
  currency: Currency;
  idPrefix: string;
  index: number;
}

/** The same four as the columns of a line grid. */
export function amountLineColumns<Values extends AmountLinedValues>(
  text: AmountLineText,
): readonly LineColumn<AmountCellProps<Values>>[] {
  const cell = ({ form, idPrefix, index }: AmountCellProps<Values>) => ({
    control: amountLinesControl(form.control),
    idPrefix,
    index,
    text,
    width: '100%' as const,
  });
  return [
    {
      key: 'account',
      title: text.accountLabel,
      required: true,
      Cell: (props) => <AccountField {...cell(props)} required accounts={props.options.accounts} />,
    },
    {
      key: 'side',
      title: text.sideLabel,
      required: true,
      width: 'var(--ant-code-column-width)',
      Cell: (props) => <SideField {...cell(props)} required />,
    },
    {
      key: 'amount',
      title: text.amountLabel,
      required: true,
      align: 'end',
      width: 'var(--ant-amount-column-width)',
      Cell: (props) => <NominalField {...cell(props)} required currency={props.currency} />,
    },
    {
      key: 'cost-center',
      title: text.costCenterLabel,
      width: 'var(--ant-code-column-width)',
      Cell: (props) => (
        <CostCenterField {...cell(props)} costCenters={props.options.cost_centers} />
      ),
    },
  ];
}
