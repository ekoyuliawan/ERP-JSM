import type { Currency } from '../lib/api/client';
import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';
import { LineFigure } from './LineGrid';

/** What says where a figure a line only reads belongs, and how it is written. */
export interface LineFigureProps {
  /** The column's name, said with the line. */
  label: string;
  /** The line, counted from 1. */
  line: number;
  currency: Currency;
}

/** An amount a line reads and does not type, such as what is owed; nothing while it is unknown. */
export function LineAmount({
  label,
  line,
  amount,
  currency,
}: LineFigureProps & { amount: string | undefined }) {
  return amount === undefined ? null : (
    <LineFigure
      label={messages.documentForm.inLine(label, line)}
      shown={formatAmount(amount, currency.minor_unit)}
    />
  );
}
