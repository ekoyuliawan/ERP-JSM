import { Typography } from 'antd';

import { messages } from '../lib/messages';
import { compareAmounts, formatAmount } from '../lib/money';
import { Amount } from './Amount';
import type { LineFigureProps } from './LineAmount';
import { ReadValue } from './ReadValue';

/**
 * What a document line leaves to be paid; marked when the line pays more than what is owed, and
 * nothing while that is unknown.
 */
export function RemainingFigure({
  label,
  line,
  remaining,
  currency,
}: LineFigureProps & { remaining: string | undefined }) {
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
