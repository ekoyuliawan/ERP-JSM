import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Col } from 'antd';
import { useWatch } from 'react-hook-form';

import { CashTransferFlows } from '../components/CashTransferFlows';
import {
  type DocumentFormDeclaration,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { ChoiceSelect, NumberInput, RefSelect } from '../components/DocumentFormFields';
import { FormSection, HeaderFields } from '../components/HeaderFields';
import { MoneyHeaderFields } from '../components/MoneyHeaderFields';
import { NominalTotal } from '../components/NominalTotal';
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
import { moneyHeaderControl, nominalControl } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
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
        <Col span={12}>
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="source_cash_account_id"
            label={text.sourceLabel}
            id={`${idPrefix}-source`}
            required
            width="100%"
            offered={options.cash_accounts}
          />
        </Col>
        <Col span={12}>
          <RefSelect
            control={control}
            idPrefix={idPrefix}
            name="destination_cash_account_id"
            label={text.destinationLabel}
            id={`${idPrefix}-destination`}
            required
            width="100%"
            offered={options.cash_accounts}
          />
        </Col>
        <MoneyHeaderFields
          control={moneyHeaderControl(control)}
          idPrefix={idPrefix}
          text={text}
          beside={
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
          }
          notesSpan={24}
        />
      </HeaderFields>
      <FormSection title={text.feeTitle} help={text.feeHelp}>
        <HeaderFields>
          <Col span={8}>
            <RefSelect
              control={control}
              idPrefix={idPrefix}
              name="fee_account_id"
              label={text.feeAccountLabel}
              id={`${idPrefix}-fee-account`}
              required={charged}
              width="100%"
              offered={options.fee_accounts}
              clearable
            />
          </Col>
          <Col span={4}>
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
          </Col>
          <Col span={6}>
            <RefSelect
              control={control}
              idPrefix={idPrefix}
              name="fee_cost_center_id"
              label={text.feeCostCenterLabel}
              id={`${idPrefix}-fee-cost-center`}
              width="100%"
              offered={options.cost_centers}
              clearable
            />
          </Col>
          <Col span={6}>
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
          </Col>
        </HeaderFields>
      </FormSection>
    </>
  );
}

/** The Nominal as the Total in the bar, as the Transfer's page leads with it. */
function TransferTotal({ form, currency }: PartProps) {
  return (
    <NominalTotal
      control={nominalControl(form.control)}
      idPrefix={idPrefix}
      label={text.amountLabel}
      minorUnit={currency.minor_unit}
    />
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
  return <CashTransferFlows outflow={outflow} inflow={inflow} minorUnit={currency.minor_unit} />;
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
  focusFirstEmpty: [
    'source_cash_account_id',
    'destination_cash_account_id',
    'document_date',
    'amount',
  ],
  Header: TransferHeader,
  framed: { Total: TransferTotal },
  Totals: TransferFlows,
};

export function NewCashTransferPage() {
  return <DocumentFormPage form={cashTransferForm} />;
}

export function EditCashTransferPage() {
  const { cashTransferId } = editRoute.useParams();
  return <DocumentFormPage form={cashTransferForm} id={cashTransferId} />;
}
