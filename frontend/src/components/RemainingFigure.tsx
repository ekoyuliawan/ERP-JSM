import { Typography } from 'antd';

import type { Currency } from '../lib/api/client';
import { compareAmounts, formatAmount } from '../lib/money';
import { Amount } from './Amount';
import { ReadValue } from './ReadValue';

/** What a document line leaves to be paid; marked when the line pays more than what is owed. */
export function RemainingFigure({
  label,
  remaining,
  currency,
}: {
  label: string;
  remaining: string;
  currency: Currency;
}) {
  const shown = formatAmount(remaining, currency.minor_unit);
  return (
    <ReadValue aria-label={label} title={shown}>
      {compareAmounts(remaining, '0') < 0 ? (
        <Typography.Text type="danger">{shown}</Typography.Text>
      ) : (
        <Amount shown={shown} />
      )}
    </ReadValue>
  );
}
