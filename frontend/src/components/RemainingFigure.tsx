import { Typography } from 'antd';

import type { Currency } from '../lib/api/client';
import { messages } from '../lib/messages';
import { compareAmounts, formatAmount } from '../lib/money';
import { Amount } from './Amount';
import { LineFigure } from './LineGrid';
import { ReadValue } from './ReadValue';

interface LineAmountProps {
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
}: LineAmountProps & { amount: string | undefined }) {
  return amount === undefined ? null : (
    <LineFigure
      label={messages.documentForm.inLine(label, line)}
      shown={formatAmount(amount, currency.minor_unit)}
    />
  );
}

/**
 * What a document line leaves to be paid; marked when the line pays more than what is owed, and
 * nothing while that is unknown.
 */
export function RemainingFigure({
  label,
  line,
  remaining,
  currency,
}: LineAmountProps & { remaining: string | undefined }) {
  if (remaining === undefined) {
    return null;
  }
  const shown = formatAmount(remaining, currency.minor_unit);
  return (
    <ReadValue aria-label={messages.documentForm.inLine(label, line)} title={shown}>
      {compareAmounts(remaining, '0') < 0 ? (
        <Typography.Text type="danger">{shown}</Typography.Text>
      ) : (
        <Amount shown={shown} />
      )}
    </ReadValue>
  );
}
