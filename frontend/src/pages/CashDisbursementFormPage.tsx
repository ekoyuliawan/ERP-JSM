import { zodResolver } from '@hookform/resolvers/zod';
import { getRouteApi } from '@tanstack/react-router';
import { Flex, Tag, Typography, theme } from 'antd';
import { useWatch } from 'react-hook-form';

import { AmountLineFields } from '../components/AmountLineFields';
import { DateField, LineText, RefSelect } from '../components/DocumentFormFields';
import {
  type DocumentFormDeclaration,
  type DocumentLineProps,
  type DocumentPartProps,
  DocumentFormPage,
} from '../components/DocumentFormPage';
import { TextField } from '../components/TextField';
import { cashDisbursementFormApi } from '../hooks/useCashDisbursements';
import type {
  CashDisbursement,
  CashDisbursementFormOptions,
  CashDisbursementInput,
} from '../lib/api/client';
import {
  type CashDisbursementValues,
  cashDisbursementFields,
  cashDisbursementInput,
  cashDisbursementSchema,
  cashDisbursementValues,
  emptyLine,
  netTotal,
  newCashDisbursementValues,
} from '../lib/cashDisbursementForm';
import { amountLinesControl, linePath } from '../lib/documentForm';
import { messages } from '../lib/messages';
import { formatAmount, isPositive } from '../lib/money';
import { cashDisbursements } from '../lib/sourceDocuments';

const text = messages.cashDisbursements;
const editRoute = getRouteApi('/shell/cash-bank/disbursements/$cashDisbursementId/edit');

type PartProps = DocumentPartProps<
  CashDisbursement,
  CashDisbursementFormOptions,
  CashDisbursementValues
>;

function DisbursementHeader({ form, options, idPrefix }: PartProps) {
  const { token } = theme.useToken();
  const { control } = form;
  return (
    <>
      <Flex gap={token.marginMD} wrap>
        <RefSelect
          control={control}
          idPrefix={idPrefix}
          name="cash_account_id"
          label={text.cashAccountLabel}
          id="cash-disbursement-cash-account"
          width={280}
          offered={options.cash_accounts}
        />
        <DateField
          control={control}
          idPrefix={idPrefix}
          name="document_date"
          label={text.dateLabel}
          id="cash-disbursement-date"
        />
        <Flex vertical flex={1}>
          <TextField control={control} idPrefix={idPrefix} name="payee" label={text.payeeLabel} />
        </Flex>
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
      <Typography.Paragraph type="secondary">{text.linesHelp}</Typography.Paragraph>
    </>
  );
}

function DisbursementLine({
  form,
  options,
  currency,
  idPrefix,
  index,
}: DocumentLineProps<CashDisbursement, CashDisbursementFormOptions, CashDisbursementValues>) {
  const no = index + 1;
  const { control } = form;
  return (
    <>
      <AmountLineFields
        control={amountLinesControl(control)}
        idPrefix={idPrefix}
        index={index}
        currency={currency}
        accounts={options.accounts}
        costCenters={options.cost_centers}
        text={text}
      />
      <LineText
        control={control}
        idPrefix={idPrefix}
        name={linePath(index, 'description')}
        label={text.descriptionLabel}
        line={no}
        width={220}
      />
    </>
  );
}

/** The total that leaves the Rekening Kas/Bank, recomputed as the User types. */
function NetTotal({ form, currency }: PartProps) {
  const { token } = theme.useToken();
  const lines = useWatch({ control: form.control, name: 'lines' });
  const total = netTotal(lines);
  return (
    <Flex
      justify="end"
      align="center"
      gap={token.marginLG}
      style={{ marginBottom: token.marginMD }}
    >
      <span style={{ whiteSpace: 'nowrap' }}>
        <span id="cash-disbursement-net-total">{text.netTotalLabel}</span>:{' '}
        <output aria-labelledby="cash-disbursement-net-total">
          {formatAmount(total, currency.minor_unit)}
        </output>
      </span>
      {!isPositive(total) && <Tag color="warning">{text.notPositive}</Tag>}
    </Flex>
  );
}

const cashDisbursementForm: DocumentFormDeclaration<
  CashDisbursement,
  CashDisbursementFormOptions,
  CashDisbursementValues,
  CashDisbursementInput
> = {
  document: cashDisbursements,
  text,
  idPrefix: 'cash-disbursement',
  fetchOptions: cashDisbursementFormApi.fetchOptions,
  create: cashDisbursementFormApi.create,
  update: cashDisbursementFormApi.update,
  resolver: (currency) => zodResolver(cashDisbursementSchema(currency)),
  defaults: (current, day) =>
    current === undefined ? newCashDisbursementValues(day) : cashDisbursementValues(current),
  fields: cashDisbursementFields,
  toInput: cashDisbursementInput,
  emptyLine,
  held: (current) => [
    current.cash_account,
    ...current.lines.flatMap((line) => [line.account, line.cost_center]),
  ],
  Header: DisbursementHeader,
  Line: DisbursementLine,
  Totals: NetTotal,
};

export function NewCashDisbursementPage() {
  return <DocumentFormPage form={cashDisbursementForm} />;
}

export function EditCashDisbursementPage() {
  const { cashDisbursementId } = editRoute.useParams();
  return <DocumentFormPage form={cashDisbursementForm} id={cashDisbursementId} />;
}
