import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { useMemo } from 'react';
import { type Control, type UseFormReturn, useWatch } from 'react-hook-form';

import { BillHeaderFields, chosenVendor, VendorTermAside } from '../components/BillFormParts';
import { NumberInput, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { TotalFigure } from '../components/DocumentTotals';
import { HeaderField } from '../components/HeaderFields';
import { LineTaxFields } from '../components/LineTaxFields';
import { TextField } from '../components/TextField';
import { vendorDepositFormApi } from '../hooks/useVendorDeposits';
import type {
  Currency,
  VendorDeposit,
  VendorDepositFormOptions,
  VendorDepositInput,
} from '../lib/api/client';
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
import { documentTotals } from '../lib/lineTax';
import { fillValue } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount, isPositive, subtractAmounts } from '../lib/money';
import { vendorDeposits } from '../lib/sourceDocuments';
import {
  type VendorDepositValues,
  depositLine,
  newVendorDepositValues,
  vendorDepositFields,
  vendorDepositInput,
  vendorDepositSchema,
  vendorDepositValues,
} from '../lib/vendorDepositForm';

const text = messages.vendorDeposits;
const editRoute = getRouteApi('/shell/purchasing/deposits/$vendorDepositId/edit');

type PartProps = DocumentPartProps<VendorDeposit, VendorDepositFormOptions, VendorDepositValues>;

/** The taxes of the one value as the shared tax helpers see them. */
function taxedDeposit(form: UseFormReturn<VendorDepositValues>): TaxedForm {
  return {
    line: () => depositLine(form.getValues()),
    clear: (field) => {
      fillValue(form, field, null);
    },
    setBasis: (value) => {
      form.setValue('tax_basis', value);
    },
    recheck: (field) => {
      if (form.getFieldState(field).invalid) {
        void form.trigger(field);
      }
    },
  };
}

/** The one value and what the form holds of its taxes, as the User types. */
function useDepositLine(control: Control<VendorDepositValues>) {
  const [amount, tax_code_id, ppn_amount, pph23_amount, tax_basis, ppn_creditable] = useWatch({
    control,
    name: ['amount', 'tax_code_id', 'ppn_amount', 'pph23_amount', 'tax_basis', 'ppn_creditable'],
  });
  return depositLine({
    amount,
    tax_code_id,
    ppn_amount,
    pph23_amount,
    tax_basis,
    ppn_creditable,
  });
}

/** Under Nominal and Kode Pajak: its PPN and PPh 23, and whether the PPN can be credited. */
function DepositTaxes({ form, options, saved, currency, idPrefix }: PartProps) {
  const rules = useMemo(() => taxRulesOf(options.tax_codes), [options]);
  const vendorId = useWatch({ control: form.control, name: 'vendor_id' });
  const line = useDepositLine(form.control);
  const vendor = chosenVendor(options, saved, vendorId);
  const rule = rules.get(line.tax_code_id);
  return (
    <LineTaxFields
      control={taxControl(form.control)}
      idPrefix={idPrefix}
      values={line}
      computed={rule === undefined ? null : previewTaxes(line, rules, vendor.hasNpwp, currency)}
      bears={{
        ppn: vendor.isPkp && rule !== undefined && isPositive(rule.ppnRate),
        pph23: rule !== undefined && isPositive(rule.pph23Rate),
      }}
      isIndividual={vendor.known?.vendor_type === 'INDIVIDUAL'}
      minorUnit={currency.minor_unit}
      onRestore={(field) => {
        restoreTax(taxedDeposit(form), field);
        form.setFocus(field);
      }}
      onType={(field) => {
        holdTax(taxedDeposit(form), field);
      }}
      onRecheck={taxedDeposit(form).recheck}
    />
  );
}

function DepositHeader(props: PartProps) {
  const { form, options, saved, currency, idPrefix } = props;
  const { control, trigger } = form;
  return (
    <>
      <BillHeaderFields
        form={form}
        options={options}
        saved={saved}
        idPrefix={idPrefix}
        onVendorChosen={() => {
          restoreTaxes(taxedDeposit(form));
          // A Vendor not PKP refuses the Kode Pajak with PPN already chosen.
          void trigger('tax_code_id');
        }}
      >
        <HeaderField holds="name">
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="description"
            label={text.descriptionLabel}
            required
          />
        </HeaderField>
        <HeaderField holds="amount">
          <NumberInput
            control={control}
            idPrefix={idPrefix}
            name="amount"
            label={text.amountLabel}
            id={`${idPrefix}-amount`}
            required
            width="100%"
            format={(amount) => formatAmount(amount, currency.minor_unit)}
          />
        </HeaderField>
        <HeaderField holds="code">
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="tax_code_id"
            label={text.taxCodeLabel}
            id={`${idPrefix}-tax-code`}
            placeholder={text.noTax}
            width="100%"
            offered={options.tax_codes}
            clearable
            onChosen={() => {
              restoreTaxes(taxedDeposit(form));
            }}
          />
        </HeaderField>
      </BillHeaderFields>
      <DepositTaxes {...props} />
    </>
  );
}

function DepositAside({ form, options, saved }: PartProps) {
  const vendorId = useWatch({ control: form.control, name: 'vendor_id' });
  return <VendorTermAside options={options} saved={saved} vendorId={vendorId} discounted={false} />;
}

/** Whether the value lacks what Ajukan asks of it, which a Draf is saved without. */
function lacksValue(description: string, amount: string): boolean {
  return description.trim() === '' || amount.trim() === '';
}

/** The totals of the form as the server will work them out, with what is owed to the Vendor. */
function usePreview(
  control: Control<VendorDepositValues>,
  options: VendorDepositFormOptions,
  saved: VendorDeposit | undefined,
  currency: Currency,
) {
  const rules = useMemo(() => taxRulesOf(options.tax_codes), [options]);
  const [vendorId, description] = useWatch({ control, name: ['vendor_id', 'description'] });
  const line = useDepositLine(control);
  const { hasNpwp } = chosenVendor(options, saved, vendorId);
  // Only a complete value counts, as on the saved Draf.
  const computed = lacksValue(description, line.unit_price)
    ? null
    : previewTaxes(line, rules, hasNpwp, currency);
  const totals = documentTotals([computed === null ? null : withTypedTaxes(computed, line)]);
  return { ...totals, netPayable: subtractAmounts(totals.total, totals.estimatedPph23) };
}

/** The figures of the bar: what is used, and the Utang ke Vendor they come to. */
function DepositTotal({ form, options, saved, currency }: PartProps) {
  const totals = usePreview(form.control, options, saved, currency);
  const [description, amount] = useWatch({
    control: form.control,
    name: ['description', 'amount'],
  });
  // A new form is not provisional before anything is typed.
  const provisional =
    lacksValue(description, amount) &&
    (saved !== undefined || description.trim() !== '' || amount.trim() !== '');
  const used = (id: string, label: string, figure: string) =>
    compareAmounts(figure, '0') === 0 ? [] : [{ id, label, amount: figure }];
  return (
    <TotalFigure
      before={[
        // Left out while provisional: a 0 under the Nominal just typed would read as lost.
        ...(provisional
          ? []
          : [{ id: 'vendor-deposit-amount', label: text.amountLabel, amount: totals.subtotal }]),
        ...used('vendor-deposit-dpp', text.totalDppLabel, totals.totalDpp),
        ...used('vendor-deposit-ppn', text.ppnLabel, totals.totalPpn),
        {
          id: 'vendor-deposit-total',
          label: provisional ? messages.documentForm.provisionalTotalLabel : text.totalLabel,
          amount: totals.total,
        },
        ...used(
          'vendor-deposit-pph23',
          text.totalPph23Label,
          subtractAmounts('0', totals.estimatedPph23),
        ),
      ]}
      id="vendor-deposit-net-payable"
      label={provisional ? text.provisionalNetPayableLabel : text.netPayableLabel}
      amount={totals.netPayable}
      minorUnit={currency.minor_unit}
    />
  );
}

function useDepositStanding({ form }: PartProps) {
  const [billNumber, description, amount] = useWatch({
    control: form.control,
    name: ['vendor_bill_number', 'description', 'amount'],
  });
  const lacking = [
    ...(billNumber.trim() === '' ? [text.billNumberMissing] : []),
    ...(lacksValue(description, amount) ? [messages.documentForm.incompleteLabel] : []),
  ].join('; ');
  return lacking === '' ? undefined : { blocks: true, lacking };
}

const vendorDepositForm: DocumentFormDeclaration<
  VendorDeposit,
  VendorDepositFormOptions,
  VendorDepositValues,
  VendorDepositInput
> = {
  document: vendorDeposits,
  text,
  idPrefix: 'vendor-deposit',
  fetchOptions: vendorDepositFormApi.fetchOptions,
  create: vendorDepositFormApi.create,
  update: vendorDepositFormApi.update,
  resolver: (currency, options) => zodResolver(vendorDepositSchema(options, currency)),
  defaults: (deposit, day) =>
    deposit === undefined ? newVendorDepositValues(day) : vendorDepositValues(deposit),
  fields: () => vendorDepositFields,
  toInput: vendorDepositInput,
  held: (deposit) => [deposit.vendor, deposit.tax_code],
  focusFirstEmpty: ['vendor_id', 'vendor_bill_number', 'bill_date', 'description', 'amount'],
  // Its one line: a Draf may leave them blank, Ajukan may not.
  needsFilled: [
    { field: 'description', message: text.descriptionRequired },
    { field: 'amount', message: text.amountRequired },
  ],
  useStanding: useDepositStanding,
  Header: DepositHeader,
  framed: { Aside: DepositAside, Total: DepositTotal },
};

export function NewVendorDepositPage() {
  return <DocumentFormPage form={vendorDepositForm} />;
}

export function EditVendorDepositPage() {
  const { vendorDepositId } = editRoute.useParams();
  return <DocumentFormPage form={vendorDepositForm} id={vendorDepositId} />;
}
