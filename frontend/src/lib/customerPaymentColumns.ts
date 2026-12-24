import type { TableColumnsType } from 'antd';
import type { ReactNode } from 'react';

import type { CustomerPaymentAllocation } from './api/client';

/** What the amounts of a Penerimaan Pelanggan's allocations are called where they are shown. */
export interface CustomerPaymentAmountLabels {
  cashLabel: string;
  discountLabel: string;
  pph23Label: string;
  creditUsedLabel: string;
  settledLabel: string;
}

/** One amount each allocation carries. */
export interface CustomerPaymentAmount {
  key: string;
  label: string;
  amountOf: (line: CustomerPaymentAllocation) => string;
  /** A part of Dilunasi besides the Tunai, which a receipt may not use at all. */
  deduction: boolean;
}

/** The amounts of an allocation in the order they are shown, by the detail page and its print. */
export function customerPaymentAmounts(
  labels: CustomerPaymentAmountLabels,
): CustomerPaymentAmount[] {
  return [
    { key: 'cash', label: labels.cashLabel, amountOf: (line) => line.cash, deduction: false },
    {
      key: 'discount',
      label: labels.discountLabel,
      amountOf: (line) => line.discount,
      deduction: true,
    },
    {
      key: 'pph23',
      label: labels.pph23Label,
      amountOf: (line) => line.pph23_withheld,
      deduction: true,
    },
    {
      key: 'credit-used',
      label: labels.creditUsedLabel,
      amountOf: (line) => line.credit_used,
      deduction: true,
    },
    {
      key: 'settled',
      label: labels.settledLabel,
      amountOf: (line) => line.settled,
      deduction: false,
    },
  ];
}

export function customerPaymentAmountColumns(
  amounts: readonly CustomerPaymentAmount[],
  money: (amount: string) => ReactNode,
): TableColumnsType<CustomerPaymentAllocation> {
  return amounts.map(({ key, label, amountOf }) => ({
    title: label,
    key,
    align: 'right',
    render: (_, line) => money(amountOf(line)),
  }));
}
