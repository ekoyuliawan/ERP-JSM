import type { TableColumnsType } from 'antd';

import type { CreditNoteLine } from './api/client';
import { formatAmount } from './money';

/** What the amount columns of a Nota Kredit's lines are called where they are shown. */
export interface CreditNoteAmountLabels {
  amountLabel: string;
  dppLabel: string;
  ppnLabel: string;
}

/** Nilai dibatalkan, DPP Nilai Lain and PPN of each line, shared by the detail page and its print. */
export function creditNoteAmountColumns(
  minorUnit: number,
  labels: CreditNoteAmountLabels,
): TableColumnsType<CreditNoteLine> {
  const money = (amount: string) => formatAmount(amount, minorUnit);
  return [
    {
      title: labels.amountLabel,
      key: 'amount',
      align: 'right',
      render: (_, line) => money(line.amount),
    },
    {
      title: labels.dppLabel,
      key: 'dpp',
      align: 'right',
      render: (_, line) => money(line.dpp_amount),
    },
    {
      title: labels.ppnLabel,
      key: 'ppn',
      align: 'right',
      render: (_, line) => money(line.ppn_amount),
    },
  ];
}
