import type { TableColumnsType } from 'antd';
import type { ReactNode } from 'react';

import type { CreditNoteLine } from './api/client';

/** What the amount columns of a Nota Kredit's lines are called where they are shown. */
export interface CreditNoteAmountLabels {
  amountLabel: string;
  dppLabel: string;
  ppnLabel: string;
}

/** Nilai dibatalkan, DPP Nilai Lain and PPN of each line, shared by the detail page and its print. */
export function creditNoteAmountColumns(
  labels: CreditNoteAmountLabels,
  money: (amount: string | undefined) => ReactNode,
): TableColumnsType<CreditNoteLine> {
  const amounts = [
    { key: 'amount', label: labels.amountLabel, amountOf: (line: CreditNoteLine) => line.amount },
    { key: 'dpp', label: labels.dppLabel, amountOf: (line: CreditNoteLine) => line.dpp_amount },
    { key: 'ppn', label: labels.ppnLabel, amountOf: (line: CreditNoteLine) => line.ppn_amount },
  ];
  return amounts.map(({ key, label, amountOf }) => ({
    title: label,
    key,
    align: 'right',
    render: (_, line) => money(amountOf(line)),
  }));
}
