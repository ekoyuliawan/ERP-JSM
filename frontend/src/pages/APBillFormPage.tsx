import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { useMemo } from 'react';
import { type Control, type UseFormReturn, useWatch } from 'react-hook-form';

import { Amount } from '../components/Amount';
import { APBillDeposits, APBillDepositsToggle } from '../components/APBillDeposits';
import { BillHeaderFields, chosenVendor, VendorTermAside } from '../components/BillFormParts';
import { LineText, NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { openedFor } from '../components/openedFor';
import { TotalFigure } from '../components/DocumentTotals';
import type { LineColumn } from '../components/LineGrid';
import { LineTaxFields } from '../components/LineTaxFields';
import { pricedLineColumns } from '../components/PricedLineColumns';
import { ReadValue } from '../components/ReadValue';
import { TaxLane, TaxMark } from '../components/TaxLane';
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
  isCompleteBillLine,
  isIncompleteBillLine,
  isIncompleteDeduction,
  newAPBillValues,
  totalDeductions,
} from '../lib/apBillForm';
import { chosenShare, depositRefusal } from '../lib/apBillDeposits';
import type { APBill, APBillFormOptions, APBillInput, Currency } from '../lib/api/client';
import {
  type TaxedForm,
  holdTax,
  lineTaxes,
  previewTaxes,
  restoreTax,
  restoreTaxes,
  taxRulesOf,
  termDueDate,
  withTypedTaxes,
  taxControl,
} from '../lib/billForm';
import { fillValue, isBlankLine, lineAt, linePath } from '../lib/documentForm';
import { lineNumbers } from '../lib/lineChecks';
import { documentTotals } from '../lib/lineTax';
import { messages } from '../lib/messages';
import {
  compareAmounts,
  formatAmount,
  isPositive,
  subtractAmounts,
  sumAmounts,
} from '../lib/money';
import { apBills } from '../lib/sourceDocuments';

const text = messages.apBills;
const shared = messages.documentForm;
const { inLine } = shared;
const editRoute = getRouteApi('/shell/purchasing/bills/$apBillId/edit');
const newRoute = getRouteApi('/shell/purchasing/bills/new');

type PartProps = DocumentPartProps<APBill, APBillFormOptions, APBillValues>;

/** The taxes of line `index` as the shared tax helpers see them. */
function taxedLine(form: UseFormReturn<APBillValues>, index: number): TaxedForm {
  return {
    line: () => form.getValues(lineAt(index)),
    clear: (field) => {
      fillValue(form, linePath(index, field), null);
    },
    setBasis: (value) => {
      form.setValue(linePath(index, 'tax_basis'), value);
    },
    recheck: (field) => {
      const name = linePath(index, field);
      if (form.getFieldState(name).invalid) {
        void form.trigger(name);
      }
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
      foldsRare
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
      {isIncompleteBillLine(line)
        ? '–'
        : preview !== null && <Amount shown={formatAmount(preview.amount, currency.minor_unit)} />}
    </ReadValue>
  );
}

/** A line's taxes, as its Kode Pajak and the chosen Vendor make them, and what the User made. */
function useLineTaxes({ form, options, saved, currency, index }: LineCellProps) {
  const rules = useMemo(() => taxRulesOf(options.tax_codes), [options]);
  const [vendorId, line] = useWatch({ control: form.control, name: ['vendor_id', lineAt(index)] });
  const vendor = chosenVendor(options, saved, vendorId);
  return { ...lineTaxes(line, rules, vendor, currency), line, vendor };
}

/** Beside the Kode Pajak of a line whose PPN or PPh 23 is not what is worked out. */
function ChangedTaxMark(props: LineCellProps) {
  const { differs } = useLineTaxes(props);
  const no = props.index + 1;
  const said = [
    ...(differs.ppn ? [text.ppnDiffersOnLine(no)] : []),
    ...(differs.pph23 ? [text.pph23DiffersOnLine(no)] : []),
  ].join('; ');
  return said === '' ? null : <TaxMark said={said} />;
}

const lineColumns = pricedLineColumns<APBillValues, LineCellProps>(text, {
  first: {
    key: 'account',
    title: text.accountLabel,
    required: true,
    Cell: AccountCell,
  },
  Amount: AmountCell,
  onTaxCodeChosen: ({ form, index }) => {
    restoreTaxes(taxedLine(form, index));
  },
  TaxMark: ChangedTaxMark,
});

/** In the lane: a line's PPN and PPh 23, and whether the PPN can be credited. */
function LineTaxes(props: LineCellProps) {
  const { form, currency, idPrefix, index } = props;
  const { computed, bears, line, vendor } = useLineTaxes(props);
  const bearsSome = bears.ppn || bears.pph23;
  const none = bearsSome ? text.lineTaxNeedsAmount : text.noLineTax;
  return (
    <TaxLane
      title={text.taxLane(index + 1)}
      empty={bearsSome && computed !== null ? undefined : none}
    >
      <LineTaxFields
        control={taxControl(form.control)}
        idPrefix={idPrefix}
        index={index}
        values={line}
        computed={computed}
        bears={bears}
        isIndividual={vendor.known?.vendor_type === 'INDIVIDUAL'}
        minorUnit={currency.minor_unit}
        onRestore={(field) => {
          restoreTax(taxedLine(form, index), field);
          form.setFocus(linePath(index, field));
        }}
        onType={(field) => {
          holdTax(taxedLine(form, index), field);
        }}
        onRecheck={taxedLine(form, index).recheck}
      />
    </TaxLane>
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
        // The column says the rest, and is too narrow for the whole name.
        placeholder={text.costCenterLabel}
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
  const shares = deposits.map((chosen) => chosenShare(chosen, open, saved, currency));
  const deducted = {
    amount: sumAmounts(shares.map(({ amount }) => amount)),
    ppn: sumAmounts(shares.map(({ ppn }) => ppn)),
    pph23: sumAmounts(shares.map(({ pph23 }) => pph23)),
  };
  const { hasNpwp } = chosenVendor(options, saved, vendorId);
  // Only a complete line counts, as on the saved Draf.
  const totals = documentTotals(
    lines.map((line) => {
      const computed = isCompleteBillLine(line)
        ? previewTaxes(line, rules, hasNpwp, currency)
        : null;
      return computed === null ? null : withTypedTaxes(computed, line);
    }),
  );
  const incompleteAt = lineNumbers(lines, isIncompleteBillLine);
  const incompleteDeductionsAt = lineNumbers(deductions, isIncompleteDeduction);
  const nothingFilled = lines.every(isBlankLine);
  return {
    ...totals,
    incompleteAt,
    incompleteDeductionsAt,
    nothingFilled,
    // A new form is not provisional before anything is typed; a saved Draf without lines is.
    provisional:
      incompleteAt.length > 0 ||
      incompleteDeductionsAt.length > 0 ||
      (saved !== undefined && nothingFilled),
    deductions,
    deposits: shares.length === 0 ? undefined : deducted,
    netPayable: subtractAmounts(
      sumAmounts([subtractAmounts(totals.total, totals.estimatedPph23), deducted.pph23]),
      sumAmounts([totalDeductions(deductions), deducted.amount, deducted.ppn]),
    ),
  };
}

/** What the lines' taxes differ in from what is worked out, said under how the form stands. */
function taxNotes(differing: readonly { line: number; ppn: boolean; pph23: boolean }[]) {
  const said = (
    lines: readonly { line: number }[],
    one: (line: number) => string,
    many: (count: number) => string,
  ) => {
    const [first, ...rest] = lines;
    if (first === undefined) {
      return [];
    }
    return [rest.length === 0 ? one(first.line) : many(lines.length)];
  };
  return [
    ...said(
      differing.filter(({ ppn }) => ppn),
      text.ppnDiffersOnLine,
      text.ppnDiffersOnLines,
    ),
    ...said(
      differing.filter(({ pph23 }) => pph23),
      text.pph23DiffersOnLine,
      text.pph23DiffersOnLines,
    ),
  ];
}

/** The figures of the bar: what is used, and the Utang ke Vendor they come to. */
function BillTotal({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, options, saved, currency);
  const taken = totals.deposits;
  const deducted = totalDeductions(totals.deductions);
  const less = (amount: string) => subtractAmounts('0', amount);
  const used = (amount: string) => compareAmounts(amount, '0') !== 0;
  // Net of what the deposits already withheld, so every figure after the Total comes off it.
  const withheld = subtractAmounts(totals.estimatedPph23, taken?.pph23 ?? '0');
  return (
    <TotalFigure
      before={[
        { id: 'ap-bill-subtotal', label: text.subtotalLabel, amount: totals.subtotal },
        ...(used(totals.totalPpn)
          ? [{ id: 'ap-bill-total-ppn', label: text.ppnLabel, amount: totals.totalPpn }]
          : []),
        {
          id: 'ap-bill-total',
          label: totals.provisional ? shared.provisionalTotalLabel : text.totalLabel,
          amount: totals.total,
        },
        ...(used(withheld)
          ? [{ id: 'ap-bill-total-pph23', label: text.totalPph23Label, amount: less(withheld) }]
          : []),
        ...(used(deducted)
          ? [
              {
                id: 'ap-bill-total-deductions',
                label: text.totalDeductionsLabel,
                amount: less(deducted),
              },
            ]
          : []),
        ...(taken !== undefined && used(taken.amount)
          ? [
              {
                id: 'ap-bill-total-deposit',
                label: text.totalDepositLabel,
                amount: less(taken.amount),
              },
            ]
          : []),
        ...(taken !== undefined && used(taken.ppn)
          ? [
              {
                id: 'ap-bill-total-deposit-ppn',
                label: text.totalDepositPpnLabel,
                amount: less(taken.ppn),
              },
            ]
          : []),
      ]}
      id="ap-bill-net-payable"
      label={totals.provisional ? text.provisionalNetPayableLabel : text.netPayableLabel}
      amount={totals.netPayable}
      minorUnit={currency.minor_unit}
    />
  );
}

/**
 * A Total that is not above 0, or an Utang ke Vendor below it, is refused by Ajukan. A tax changed
 * or a Uang Muka left over is only said.
 */
function useBillStanding({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, options, saved, currency);
  const rules = useMemo(() => taxRulesOf(options.tax_codes), [options]);
  const [vendorId, lines, deposits, postingDate, billNumber] = useWatch({
    control: form.control,
    name: ['vendor_id', 'lines', 'deposits', 'posting_date', 'vendor_bill_number'],
  });
  const open = useOpenDeposits(vendorId).data;
  const vendor = chosenVendor(options, saved, vendorId);
  const differing = lines.map((line, index) => ({
    line: index + 1,
    ...lineTaxes(line, rules, vendor, currency).differs,
  }));
  const undeducted =
    deposits.length === 0 &&
    (open ?? []).some((deposit) => depositRefusal(deposit, postingDate) === undefined);
  const lacking = [
    ...(billNumber.trim() === '' ? [text.billNumberMissing] : []),
    ...(totals.incompleteAt.length > 0 ? [shared.incompleteLines(totals.incompleteAt)] : []),
    ...(totals.incompleteDeductionsAt.length > 0
      ? [text.incompleteDeductions(totals.incompleteDeductionsAt)]
      : []),
    ...(totals.nothingFilled ? [shared.noLines] : []),
  ].join('; ');
  return {
    ...(lacking === '' ? {} : { lacking }),
    blocks:
      lacking !== '' || !isPositive(totals.total) || compareAmounts(totals.netPayable, '0') < 0,
    notes: [...taxNotes(differing), ...(undeducted ? [text.depositsUndeductedShort] : [])],
  };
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
  useStanding: useBillStanding,
  dropsBlankLines: true,
  needsLine: { field: 'account_id', message: text.accountRequired },
  Header: BillHeader,
  framed: {
    columns: lineColumns,
    Note: LineTaxes,
    lane: true,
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
    SectionToggle: APBillDepositsToggle,
    Aside: BillAside,
    Total: BillTotal,
  },
};

export function NewAPBillPage() {
  const { vendor_id } = newRoute.useSearch();
  return (
    <DocumentFormPage
      // Opened again for another party, the form starts over.
      key={vendor_id ?? ''}
      form={
        vendor_id === undefined
          ? apBillForm
          : openedFor(apBillForm, (options, empty) => {
              const vendor = options.vendors.find(({ id }) => id === vendor_id);
              // As choosing the Vendor by hand does: the Jatuh tempo follows their Termin.
              return vendor === undefined
                ? {}
                : { vendor_id, due_date: termDueDate(vendor, empty.bill_date ?? '') ?? '' };
            })
      }
    />
  );
}

export function EditAPBillPage() {
  const { apBillId } = editRoute.useParams();
  return <DocumentFormPage form={apBillForm} id={apBillId} />;
}
