import { getRouteApi } from '@tanstack/react-router';
import { useWatch } from 'react-hook-form';

import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { TotalFigure } from '../components/DocumentTotals';
import { ChoiceSelect, NumberInput, RefSelect } from '../components/DocumentFormFields';
import { FormSection, HeaderField, HeaderFields, HeaderPair } from '../components/HeaderFields';
import { MoneyHeaderFields } from '../components/MoneyHeaderFields';
import { cashTransferFormApi } from '../hooks/useCashTransfers';
import type { CashTransfer, CashTransferFormOptions, CashTransferInput } from '../lib/api/client';
import {
  type CashTransferValues,
  cashTransferFields,
  cashTransferInput,
  cashTransferSchema,
  cashTransferValues,
  feeBearers,
  hasFee,
  newCashTransferValues,
  transferFlows,
} from '../lib/cashTransferForm';
import { moneyHeaderControl } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { formatAmount, parseAmount } from '../lib/money';
import { cashTransfers } from '../lib/sourceDocuments';

const text = messages.cashTransfers;
const editRoute = getRouteApi('/shell/cash-bank/transfers/$cashTransferId/edit');
const idPrefix = 'cash-transfer';

type PartProps = DocumentPartProps<CashTransfer, CashTransferFormOptions, CashTransferValues>;

const bearerOptions: { value: string; label: string }[] = feeBearers.map((bearer) => ({
  value: bearer,
  label: text.feeBearer[bearer],
}));

function TransferHeader({ form, options, currency }: PartProps) {
  const { control } = form;
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  const [fee_account_id, fee_amount, fee_cost_center_id, fee_bearer] = useWatch({
    control,
    name: ['fee_account_id', 'fee_amount', 'fee_cost_center_id', 'fee_bearer'],
  });
  const charged = hasFee({ fee_account_id, fee_amount, fee_cost_center_id, fee_bearer });
  return (
    <>
      <HeaderFields>
        <HeaderField holds="cashAccount">
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="source_cash_account_id"
            label={text.sourceLabel}
            id={`${idPrefix}-source`}
            required
            width="100%"
            offered={options.cash_accounts}
            nameOnceChosen
          />
        </HeaderField>
        <HeaderField holds="cashAccount">
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="destination_cash_account_id"
            label={text.destinationLabel}
            id={`${idPrefix}-destination`}
            required
            width="100%"
            offered={options.cash_accounts}
            nameOnceChosen
          />
        </HeaderField>
      </HeaderFields>
      {/* The two Rekening have a line of their own: wide enough for their names, they left Catatan
          alone on a second one (#806). */}
      <HeaderFields short>
        <MoneyHeaderFields
          control={moneyHeaderControl(control)}
          idPrefix={idPrefix}
          text={text}
          beside={
            <HeaderField holds="amount">
              <NumberInput
                control={control}
                idPrefix={idPrefix}
                name="amount"
                label={text.amountLabel}
                id={`${idPrefix}-amount`}
                required
                width="100%"
                format={format}
              />
            </HeaderField>
          }
        />
      </HeaderFields>
      <FormSection title={text.feeTitle} help={text.feeHelp}>
        <HeaderFields>
          <HeaderPair>
            <HeaderField holds="account">
              <RefSelect
                control={control}
                idPrefix={idPrefix}
                name="fee_account_id"
                nameOnceChosen
                label={text.feeAccountLabel}
                id={`${idPrefix}-fee-account`}
                required={charged}
                width="100%"
                offered={options.fee_accounts}
                clearable
              />
            </HeaderField>
            <HeaderField holds="amount">
              <NumberInput
                control={control}
                idPrefix={idPrefix}
                name="fee_amount"
                label={text.feeAmountLabel}
                id={`${idPrefix}-fee-amount`}
                required={charged}
                width="100%"
                format={format}
              />
            </HeaderField>
          </HeaderPair>
          <HeaderField holds="account">
            <RefSelect
              control={control}
              idPrefix={idPrefix}
              name="fee_cost_center_id"
              nameOnceChosen
              label={text.feeCostCenterLabel}
              id={`${idPrefix}-fee-cost-center`}
              width="100%"
              offered={options.cost_centers}
              clearable
            />
          </HeaderField>
          <HeaderField holds="account">
            <ChoiceSelect
              control={control}
              idPrefix={idPrefix}
              name="fee_bearer"
              label={text.feeBearerLabel}
              id={`${idPrefix}-fee-bearer`}
              required={charged}
              width="100%"
              options={bearerOptions}
              clearable
            />
          </HeaderField>
        </HeaderFields>
      </FormSection>
    </>
  );
}

/** The Nominal, with what leaves the Rekening asal and what the Rekening tujuan receives. */
function TransferTotal({ form, currency }: PartProps) {
  const [amount, feeAmount, feeBearer] = useWatch({
    control: form.control,
    name: ['amount', 'fee_amount', 'fee_bearer'],
  });
  const { outflow, inflow } = transferFlows({
    amount,
    fee_amount: feeAmount,
    fee_bearer: feeBearer,
  });
  return (
    <TotalFigure
      before={[
        { id: 'cash-transfer-outflow', label: text.outflowLabel, amount: outflow },
        { id: 'cash-transfer-inflow', label: text.inflowLabel, amount: inflow },
      ]}
      id={`${idPrefix}-total`}
      label={text.amountLabel}
      amount={parseAmount(amount) ?? '0'}
      minorUnit={currency.minor_unit}
    />
  );
}

const cashTransferForm: DocumentFormDeclaration<
  CashTransfer,
  CashTransferFormOptions,
  CashTransferValues,
  CashTransferInput
> = {
  document: cashTransfers,
  text,
  idPrefix,
  fetchOptions: cashTransferFormApi.fetchOptions,
  create: cashTransferFormApi.create,
  update: cashTransferFormApi.update,
  schema: (currency) => cashTransferSchema(currency),
  defaults: (current, day) =>
    current === undefined ? newCashTransferValues(day) : cashTransferValues(current),
  fields: () => cashTransferFields,
  toInput: cashTransferInput,
  held: (current) => [
    current.source_cash_account,
    current.destination_cash_account,
    current.fee_account,
    current.fee_cost_center,
  ],
  focusFirstEmpty: [
    'source_cash_account_id',
    'destination_cash_account_id',
    'document_date',
    'amount',
  ],
  Header: TransferHeader,
  framed: { Total: TransferTotal },
};

export function NewCashTransferPage() {
  return <DocumentFormPage form={cashTransferForm} />;
}

export function EditCashTransferPage() {
  const { cashTransferId } = editRoute.useParams();
  return <DocumentFormPage form={cashTransferForm} id={cashTransferId} />;
}
