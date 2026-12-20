import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, Select, theme } from 'antd';
import { useWatch } from 'react-hook-form';

import { CashTransferFlows } from '../components/CashTransferFlows';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { DateField, NumberInput, RefSelect } from '../components/DocumentFormFields';
import { FormField } from '../components/FormField';
import { TextField } from '../components/TextField';
import { cashTransferFormApi } from '../hooks/useCashTransfers';
import type {
  CashTransfer,
  CashTransferFeeBearer,
  CashTransferFormOptions,
  CashTransferInput,
} from '../lib/api/client';
import {
  type CashTransferValues,
  cashTransferFields,
  cashTransferInput,
  cashTransferSchema,
  cashTransferValues,
  newCashTransferValues,
  transferFlows,
} from '../lib/cashTransferForm';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { cashTransfers } from '../lib/sourceDocuments';

const text = messages.cashTransfers;
const editRoute = getRouteApi('/shell/cash-bank/transfers/$cashTransferId/edit');
const idPrefix = 'cash-transfer';
const feeBearers = ['SOURCE', 'DESTINATION'] as const satisfies readonly CashTransferFeeBearer[];

type PartProps = DocumentPartProps<CashTransfer, CashTransferFormOptions, CashTransferValues>;

const bearerOptions: { value: string; label: string }[] = feeBearers.map((bearer) => ({
  value: bearer,
  label: text.feeBearer[bearer],
}));

function TransferHeader({ form, options, currency }: PartProps) {
  const { token } = theme.useToken();
  const { control } = form;
  const format = (amount: string) => formatAmount(amount, currency.minor_unit);
  return (
    <>
      <Flex gap={token.marginMD} wrap>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="source_cash_account_id"
          label={text.sourceLabel}
          id={`${idPrefix}-source`}
          width={280}
          offered={options.cash_accounts}
        />
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="destination_cash_account_id"
          label={text.destinationLabel}
          id={`${idPrefix}-destination`}
          width={280}
          offered={options.cash_accounts}
        />
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="document_date"
          label={text.dateLabel}
          id={`${idPrefix}-date`}
        />
        <NumberInput
          control={control}
          idPrefix={idPrefix}
          name="amount"
          label={text.amountLabel}
          id={`${idPrefix}-amount`}
          width={180}
          format={format}
        />
        <Flex vertical flex={1}>
          <TextField
            control={control}
            idPrefix={idPrefix}
            name="reference"
            label={text.referenceLabel}
          />
        </Flex>
      </Flex>
      <TextField
        control={control}
        idPrefix={idPrefix}
        name="notes"
        label={text.notesLabel}
        multiline
      />
      <h2 style={{ fontSize: token.fontSizeHeading5 }}>{text.feeTitle}</h2>
      <p style={{ color: token.colorTextSecondary }}>{text.feeHelp}</p>
      <Flex gap={token.marginMD} wrap>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="fee_account_id"
          label={text.feeAccountLabel}
          id={`${idPrefix}-fee-account`}
          width={280}
          offered={options.fee_accounts}
          clearable
        />
        <NumberInput
          control={control}
          idPrefix={idPrefix}
          name="fee_amount"
          label={text.feeAmountLabel}
          id={`${idPrefix}-fee-amount`}
          width={180}
          format={format}
        />
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="fee_cost_center_id"
          label={text.feeCostCenterLabel}
          id={`${idPrefix}-fee-cost-center`}
          width={220}
          offered={options.cost_centers}
          clearable
        />
        <FormField
          control={control}
          idPrefix={idPrefix}
          name="fee_bearer"
          label={text.feeBearerLabel}
          id={`${idPrefix}-fee-bearer`}
        >
          {(field, describedBy) => (
            <Select
              id={`${idPrefix}-fee-bearer`}
              aria-label={text.feeBearerLabel}
              placeholder={text.feeBearerLabel}
              style={{ width: 240 }}
              allowClear
              options={bearerOptions}
              value={field.value === '' ? undefined : field.value}
              onChange={(bearer?: string) => {
                field.onChange(bearer ?? '');
              }}
              onBlur={field.onBlur}
              {...describedBy}
            />
          )}
        </FormField>
      </Flex>
    </>
  );
}

/** What leaves the Rekening asal and what the Rekening tujuan receives, as the User types. */
function TransferFlows({ form, currency }: PartProps) {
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
    <CashTransferFlows
      outflow={outflow}
      inflow={inflow}
      minorUnit={currency.minor_unit}
      idPrefix={idPrefix}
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
  resolver: (currency) => zodResolver(cashTransferSchema(currency)),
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
  Header: TransferHeader,
  Totals: TransferFlows,
};

export function NewCashTransferPage() {
  return <DocumentFormPage form={cashTransferForm} />;
}

export function EditCashTransferPage() {
  const { cashTransferId } = editRoute.useParams();
  return <DocumentFormPage form={cashTransferForm} id={cashTransferId} />;
}
