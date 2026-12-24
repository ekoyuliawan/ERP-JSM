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
export function creditNoteAmounts(labels: CreditNoteAmountLabels) {
  return [
    { key: 'amount', label: labels.amountLabel, amountOf: (line: CreditNoteLine) => line.amount },
    { key: 'dpp', label: labels.dppLabel, amountOf: (line: CreditNoteLine) => line.dpp_amount },
    { key: 'ppn', label: labels.ppnLabel, amountOf: (line: CreditNoteLine) => line.ppn_amount },
  ];
}

export function creditNoteAmountColumns(
  minorUnit: number,
  labels: CreditNoteAmountLabels,
): TableColumnsType<CreditNoteLine> {
  return creditNoteAmounts(labels).map(({ key, label, amountOf }) => ({
    title: label,
    key,
    align: 'right',
    render: (_, line) => formatAmount(amountOf(line), minorUnit),
  }));
}
