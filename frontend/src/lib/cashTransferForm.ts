import { z } from 'zod';

import { requiredDate } from './dates';
import type {
  CashTransfer,
  CashTransferFeeBearer,
  CashTransferInput,
  Currency,
} from './api/client';
import { documentText, positiveAmount } from './documentForm';
import { messages } from './messages';
import { formatAmount, isPositive, parseAmount, subtractAmounts, sumAmounts } from './money';

const text = messages.cashTransfers;

/** The Rekening that bears the fee; empty while none is chosen. */
export type FeeBearerValue = CashTransferFeeBearer | '';

export interface CashTransferValues {
  source_cash_account_id: string;
  destination_cash_account_id: string;
  document_date: string;
  amount: string;
  reference: string;
  notes: string;
  fee_account_id: string;
  fee_amount: string;
  fee_cost_center_id: string;
  fee_bearer: FeeBearerValue;
}

/** The Rekening that may bear a transfer fee, in the order the form offers them. */
export const feeBearers = [
  'SOURCE',
  'DESTINATION',
] as const satisfies readonly CashTransferFeeBearer[];

/** Whether any of the fee is named, which makes its Akun, Nominal and bearer required. */
export function hasFee(
  values: Pick<
    CashTransferValues,
    'fee_account_id' | 'fee_amount' | 'fee_cost_center_id' | 'fee_bearer'
  >,
): boolean {
  return (
    values.fee_account_id !== '' ||
    values.fee_amount.trim() !== '' ||
    values.fee_cost_center_id !== '' ||
    values.fee_bearer !== ''
  );
}

/** The draft rules the server also checks, so most mistakes show before saving. */
export function cashTransferSchema(currency: Currency) {
  const amount = positiveAmount(currency, text);
  return z
    .object({
      source_cash_account_id: z.string().min(1, { error: text.sourceRequired }),
      destination_cash_account_id: z.string().min(1, { error: text.destinationRequired }),
      document_date: requiredDate(text.dateRequired),
      amount,
      reference: documentText('short'),
      notes: documentText('long'),
      fee_account_id: z.string(),
      fee_amount: z.string(),
      fee_cost_center_id: z.string(),
      fee_bearer: z.enum(['', ...feeBearers]),
    })
    .superRefine((values, ctx) => {
      const report = (path: keyof CashTransferValues, message: string) => {
        ctx.addIssue({ code: 'custom', path: [path], message });
      };
      if (
        values.source_cash_account_id !== '' &&
        values.source_cash_account_id === values.destination_cash_account_id
      ) {
        report('destination_cash_account_id', text.sameAccount);
      }
      if (!hasFee(values)) {
        return;
      }
      if (values.fee_account_id === '') {
        report('fee_account_id', text.feeAccountRequired);
      }
      if (values.fee_bearer === '') {
        report('fee_bearer', text.feeBearerRequired);
      }
      const fee = amount.safeParse(values.fee_amount);
      if (!fee.success) {
        for (const issue of fee.error.issues) {
          report('fee_amount', issue.message);
        }
        return;
      }
      // A fee the destination bears comes out of what it receives, which must stay above 0.
      const transferred = parseAmount(values.amount);
      const feeAmount = parseAmount(values.fee_amount);
      if (
        values.fee_bearer === 'DESTINATION' &&
        transferred !== null &&
        feeAmount !== null &&
        !isPositive(subtractAmounts(transferred, feeAmount))
      ) {
        report('fee_amount', text.feeBelowAmount);
      }
    }) satisfies z.ZodType<CashTransferValues>;
}

/** Every field the form shows a server error on. */
export const cashTransferFields = [
  'source_cash_account_id',
  'destination_cash_account_id',
  'document_date',
  'amount',
  'reference',
  'notes',
  'fee_account_id',
  'fee_amount',
  'fee_cost_center_id',
  'fee_bearer',
] as const satisfies readonly (keyof CashTransferValues)[];

export function newCashTransferValues(today: string): CashTransferValues {
  return {
    source_cash_account_id: '',
    destination_cash_account_id: '',
    document_date: today,
    amount: '',
    reference: '',
    notes: '',
    fee_account_id: '',
    fee_amount: '',
    fee_cost_center_id: '',
    fee_bearer: '',
  };
}

export function cashTransferValues(document: CashTransfer): CashTransferValues {
  const minorUnit = document.currency.minor_unit;
  return {
    source_cash_account_id: document.source_cash_account.id,
    destination_cash_account_id: document.destination_cash_account.id,
    document_date: document.document_date,
    amount: formatAmount(document.amount, minorUnit),
    reference: document.reference ?? '',
    notes: document.notes ?? '',
    fee_account_id: document.fee_account?.id ?? '',
    fee_amount:
      document.fee_amount === undefined ? '' : formatAmount(document.fee_amount, minorUnit),
    fee_cost_center_id: document.fee_cost_center?.id ?? '',
    fee_bearer: document.fee_bearer ?? '',
  };
}

/** The request for values that passed the schema: amounts become exact decimal strings. */
export function cashTransferInput(values: CashTransferValues): CashTransferInput {
  const fee = parseAmount(values.fee_amount);
  return {
    source_cash_account_id: values.source_cash_account_id,
    destination_cash_account_id: values.destination_cash_account_id,
    document_date: values.document_date,
    amount: parseAmount(values.amount) ?? values.amount,
    ...(values.reference === '' ? {} : { reference: values.reference }),
    ...(values.notes === '' ? {} : { notes: values.notes }),
    ...(values.fee_account_id === '' ? {} : { fee_account_id: values.fee_account_id }),
    ...(fee === null ? {} : { fee_amount: fee }),
    ...(values.fee_cost_center_id === '' ? {} : { fee_cost_center_id: values.fee_cost_center_id }),
    ...(values.fee_bearer === '' ? {} : { fee_bearer: values.fee_bearer }),
  };
}

/** What leaves the Rekening asal and what the Rekening tujuan receives. */
export interface TransferFlows {
  outflow: string;
  inflow: string;
}

/**
 * What a transfer moves, as typed so far: the amount, plus the fee when the Rekening asal bears
 * it from what it gives, or less the fee when the Rekening tujuan bears it from what it
 * receives. Amounts not yet valid, and a fee with no bearer yet, count as nothing.
 */
export function transferFlows(
  values: Pick<CashTransferValues, 'amount' | 'fee_amount' | 'fee_bearer'>,
): TransferFlows {
  const amount = parseAmount(values.amount) ?? '0';
  const fee = parseAmount(values.fee_amount) ?? '0';
  switch (values.fee_bearer) {
    case 'SOURCE':
      return { outflow: sumAmounts([amount, fee]), inflow: amount };
    case 'DESTINATION':
      return { outflow: amount, inflow: subtractAmounts(amount, fee) };
    case '':
      return { outflow: amount, inflow: amount };
  }
}
