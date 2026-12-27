import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Typography } from 'antd';
import { useMemo } from 'react';
import { type Control, type UseFormReturn, useWatch } from 'react-hook-form';

import { Amount } from '../components/Amount';
import { APBillDeposits } from '../components/APBillDeposits';
import { BillHeaderFields, chosenVendor, VendorTermAside } from '../components/BillFormParts';
import { LineText, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { DocumentTotals, TotalFigure } from '../components/DocumentTotals';
import type { LineColumn } from '../components/LineGrid';
import { LineTaxFields } from '../components/LineTaxFields';
import { pricedLineColumns } from '../components/PricedLineColumns';
import { ReadValue } from '../components/ReadValue';
import { apBillFormApi, useOpenDeposits } from '../hooks/useAPBills';
import {
  type APBillValues,
  apBillFields,
  apBillInput,
  apBillSchema,
  apBillValues,
  deductionPath,
  emptyDeduction,
  emptyLine,
  newAPBillValues,
  totalDeductions,
} from '../lib/apBillForm';
import { depositShare } from '../lib/apBillDeposits';
import type { APBill, APBillFormOptions, APBillInput, Currency } from '../lib/api/client';
import {
  type TaxedForm,
  holdTax,
  previewTaxes,
  restoreTax,
  restoreTaxes,
  taxRulesOf,
  withTypedTaxes,
  taxControl,
} from '../lib/billForm';
import { lineAt, linePath } from '../lib/documentForm';
import { documentTotals } from '../lib/lineTax';
import { messages } from '../lib/messages';
import { formatAmount, isPositive, parseAmount, subtractAmounts, sumAmounts } from '../lib/money';
import { apBills } from '../lib/sourceDocuments';

const text = messages.apBills;
const { inLine } = messages.documentForm;
const editRoute = getRouteApi('/shell/purchasing/bills/$apBillId/edit');

type PartProps = DocumentPartProps<APBill, APBillFormOptions, APBillValues>;

/** The taxes of line `index` as the shared tax helpers see them. */
function taxedLine(form: UseFormReturn<APBillValues>, index: number): TaxedForm {
  const change = { shouldDirty: true, shouldValidate: form.formState.isSubmitted };
  return {
    line: () => form.getValues(lineAt(index)),
    clear: (field) => {
      form.setValue(linePath(index, field), null, change);
    },
    setBasis: (value) => {
      form.setValue(linePath(index, 'tax_basis'), value);
    },
  };
}

function BillHeader({ form, options, saved, idPrefix }: PartProps) {
  const { getValues, trigger } = form;
  return (
    <BillHeaderFields
      form={form}
      options={options}
      saved={saved}
      idPrefix={idPrefix}
      onVendorChosen={() => {
        // The deposits chosen are the old Vendor's.
        form.setValue('deposits', [], { shouldDirty: true });
        getValues('lines').forEach((_, index) => {
          restoreTaxes(taxedLine(form, index));
        });
        // A Vendor not PKP refuses the Kode Pajak with PPN already on the lines.
        void trigger(getValues('lines').map((_, index) => linePath(index, 'tax_code_id')));
      }}
    />
  );
}

function BillAside({ form, options, saved }: PartProps) {
  const vendorId = useWatch({ control: form.control, name: 'vendor_id' });
  return <VendorTermAside options={options} saved={saved} vendorId={vendorId} discounted />;
}

type LineCellProps = DocumentLineProps<APBill, APBillFormOptions, APBillValues>;

function AccountCell({ form, options, idPrefix, index }: LineCellProps) {
  return (
    <RefSelect
      control={form.control}
      idPrefix={idPrefix}
      name={linePath(index, 'account_id')}
      label={text.accountLabel}
      line={index + 1}
      required
      width="100%"
      offered={options.accounts}
    />
  );
}

/** Jumlah of one line, recomputed as the User types. */
function AmountCell({ form, options, currency, index }: LineCellProps) {
  const rules = useMemo(() => taxRulesOf(options.tax_codes), [options]);
  const line = useWatch({ control: form.control, name: lineAt(index) });
  // The NPWP changes only what is withheld, never the Jumlah.
  const preview = previewTaxes(line, rules, true, currency);
  return (
    <ReadValue aria-label={inLine(text.amountLabel, index + 1)}>
      {preview !== null && <Amount shown={formatAmount(preview.amount, currency.minor_unit)} />}
    </ReadValue>
  );
}

const lineColumns = pricedLineColumns<APBillValues, LineCellProps>(text, {
  first: {
    key: 'account',
    title: text.accountLabel,
    required: true,
    holds: 'name',
    Cell: AccountCell,
  },
  Amount: AmountCell,
  onTaxCodeChosen: ({ form, index }) => {
    restoreTaxes(taxedLine(form, index));
  },
});

/** Under a line with a Kode Pajak: its PPN and PPh 23, and whether the PPN can be credited. */
function LineTaxes({ form, options, saved, currency, idPrefix, index }: LineCellProps) {
  const rules = useMemo(() => taxRulesOf(options.tax_codes), [options]);
  const [vendorId, line] = useWatch({ control: form.control, name: ['vendor_id', lineAt(index)] });
  const vendor = chosenVendor(options, saved, vendorId);
  const rule = rules.get(line.tax_code_id);
  const computed = rule === undefined ? null : previewTaxes(line, rules, vendor.hasNpwp, currency);
  return (
    <LineTaxFields
      control={taxControl(form.control)}
      idPrefix={idPrefix}
      index={index}
      values={line}
      computed={computed}
      bears={{
        ppn: vendor.isPkp && rule !== undefined && isPositive(rule.ppnRate),
        pph23: rule !== undefined && isPositive(rule.pph23Rate),
      }}
      isIndividual={vendor.known?.vendor_type === 'INDIVIDUAL'}
      minorUnit={currency.minor_unit}
      onRestore={(field) => {
        restoreTax(taxedLine(form, index), field);
        form.setFocus(linePath(index, field));
      }}
      onType={(field) => {
        holdTax(taxedLine(form, index), field);
      }}
    />
  );
}

function DeductionAccountCell({ form, options, idPrefix, index }: LineCellProps) {
  return (
    <RefSelect
      control={form.control}
      idPrefix={idPrefix}
      name={deductionPath(index, 'account_id')}
      label={text.deductionAccountLabel}
      line={index + 1}
      required
      width="100%"
      offered={options.deduction_accounts}
    />
  );
}

const deductionColumns: readonly LineColumn<LineCellProps>[] = [
  {
    key: 'account',
    title: text.accountLabel,
    required: true,
    holds: 'name',
    Cell: DeductionAccountCell,
  },
  {
    key: 'description',
    title: text.descriptionLabel,
    required: true,
    Cell: ({ form, idPrefix, index }) => (
      <LineText
        control={form.control}
        idPrefix={idPrefix}
        name={deductionPath(index, 'description')}
        label={text.deductionDescriptionLabel}
        line={index + 1}
        required
        width="100%"
      />
    ),
  },
  {
    key: 'cost-center',
    title: text.costCenterLabel,
    width: 'var(--ant-code-column-width)',
    Cell: ({ form, options, idPrefix, index }) => (
      <RefSelect
        control={form.control}
        idPrefix={idPrefix}
        name={deductionPath(index, 'cost_center_id')}
        label={text.deductionCostCenterLabel}
        line={index + 1}
        width="100%"
        shows="code"
        offered={options.cost_centers}
        clearable
      />
    ),
  },
  {
    key: 'amount',
    title: text.deductionAmountLabel,
    required: true,
    align: 'end',
    width: 'var(--ant-amount-column-width)',
    Cell: ({ form, currency, idPrefix, index }) => (
      <NumberInput
        control={form.control}
        idPrefix={idPrefix}
        name={deductionPath(index, 'amount')}
        label={text.deductionAmountLabel}
        line={index + 1}
        required
        width="100%"
        format={(amount) => formatAmount(amount, currency.minor_unit)}
      />
    ),
  },
];

/** The totals of the form as the server will work them out, with what is owed to the Vendor. */
function usePreview(
  control: Control<APBillValues>,
  options: APBillFormOptions,
  saved: APBill | undefined,
  currency: Currency,
) {
  const rules = useMemo(() => taxRulesOf(options.tax_codes), [options]);
  const [vendorId, lines, deductions, deposits] = useWatch({
    control,
    name: ['vendor_id', 'lines', 'deductions', 'deposits'],
  });
  const open = useOpenDeposits(vendorId).data;
  // What each chosen deposit takes with it; one no longer offered keeps its saved figures.
  const shares = deposits.map((chosen) => {
    const amount = parseAmount(chosen.amount) ?? '0';
    const deposit = open?.find(({ id }) => id === chosen.vendor_deposit_id);
    if (deposit !== undefined) {
      return { amount, ...depositShare(deposit, amount, currency) };
    }
    const kept = saved?.deposits.find(
      ({ vendor_deposit_id }) => vendor_deposit_id === chosen.vendor_deposit_id,
    );
    return { amount, ppn: kept?.ppn_amount ?? '0', pph23: kept?.pph23_amount ?? '0' };
  });
  const deducted = {
    amount: sumAmounts(shares.map(({ amount }) => amount)),
    ppn: sumAmounts(shares.map(({ ppn }) => ppn)),
    pph23: sumAmounts(shares.map(({ pph23 }) => pph23)),
  };
  const { hasNpwp } = chosenVendor(options, saved, vendorId);
  const totals = documentTotals(
    lines.map((line) => {
      const computed = previewTaxes(line, rules, hasNpwp, currency);
      return computed === null ? null : withTypedTaxes(computed, line);
    }),
  );
  return {
    ...totals,
    deductions,
    deposits: shares.length === 0 ? undefined : deducted,
    netPayable: subtractAmounts(
      sumAmounts([subtractAmounts(totals.total, totals.estimatedPph23), deducted.pph23]),
      sumAmounts([totalDeductions(deductions), deducted.amount, deducted.ppn]),
    ),
  };
}

function BillTotals({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, options, saved, currency);
  return (
    <DocumentTotals
      minorUnit={currency.minor_unit}
      rows={[
        { id: 'ap-bill-subtotal', label: text.subtotalLabel, amount: totals.subtotal },
        { id: 'ap-bill-total-dpp', label: text.totalDppLabel, amount: totals.totalDpp },
        { id: 'ap-bill-total-ppn', label: text.totalPpnLabel, amount: totals.totalPpn },
        { id: 'ap-bill-total', label: text.totalLabel, amount: totals.total },
        { id: 'ap-bill-total-pph23', label: text.totalPph23Label, amount: totals.estimatedPph23 },
        ...totals.deductions.map((deduction, index) => ({
          id: `ap-bill-deduction-${String(index)}`,
          label:
            deduction.description.trim() === ''
              ? text.deductionNumber(index + 1)
              : deduction.description,
          amount: parseAmount(deduction.amount) ?? '0',
        })),
        ...(totals.deposits === undefined
          ? []
          : [
              {
                id: 'ap-bill-total-deposit',
                label: text.totalDepositLabel,
                amount: totals.deposits.amount,
              },
              {
                id: 'ap-bill-total-deposit-ppn',
                label: text.totalDepositPpnLabel,
                amount: totals.deposits.ppn,
              },
              {
                id: 'ap-bill-total-deposit-pph23',
                label: text.totalDepositPph23Label,
                amount: totals.deposits.pph23,
              },
            ]),
      ]}
    >
      <Typography.Text type="secondary">{text.previewHelp}</Typography.Text>
    </DocumentTotals>
  );
}

/** The Utang ke Vendor, in the bar; the saved bill shows the server's own number. */
function BillNetPayable({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, options, saved, currency);
  return (
    <TotalFigure
      id="ap-bill-net-payable"
      label={text.netPayableLabel}
      amount={totals.netPayable}
      minorUnit={currency.minor_unit}
    />
  );
}

const apBillForm: DocumentFormDeclaration<APBill, APBillFormOptions, APBillValues, APBillInput> = {
  document: apBills,
  text,
  idPrefix: 'ap-bill',
  fetchOptions: apBillFormApi.fetchOptions,
  create: apBillFormApi.create,
  update: apBillFormApi.update,
  resolver: (currency, options) => zodResolver(apBillSchema(options, currency)),
  defaults: (bill, day) => (bill === undefined ? newAPBillValues(day) : apBillValues(bill)),
  fields: (lines, deductions, values) => apBillFields(lines, deductions, values.deposits.length),
  toInput: apBillInput,
  emptyLine,
  held: (bill) => [
    bill.vendor,
    ...bill.lines.flatMap((line) => [line.account, line.tax_code, line.cost_center]),
    ...bill.deductions.flatMap((deduction) => [deduction.account, deduction.cost_center]),
  ],
  focusFirstEmpty: ['vendor_id', 'vendor_bill_number', 'bill_date'],
  Header: BillHeader,
  framed: {
    columns: lineColumns,
    Note: LineTaxes,
    more: {
      name: 'deductions',
      title: text.deductionsTitle,
      addLabel: text.addDeduction,
      removeLabel: text.removeDeduction,
      removed: text.deductionRemoved,
      columns: deductionColumns,
      emptyRow: emptyDeduction,
    },
    Section: APBillDeposits,
    Aside: BillAside,
    Total: BillNetPayable,
  },
  Totals: BillTotals,
};

export function NewAPBillPage() {
  return <DocumentFormPage form={apBillForm} />;
}

export function EditAPBillPage() {
  const { apBillId } = editRoute.useParams();
  return <DocumentFormPage form={apBillForm} id={apBillId} />;
}
