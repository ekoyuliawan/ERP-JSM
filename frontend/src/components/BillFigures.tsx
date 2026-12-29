import { Typography } from 'antd';

import type { Settlement } from '../lib/api/client';
import { daysBetween, formatDate, today } from '../lib/dates';
import { isPositive } from '../lib/money';
import type { DocumentFact } from './DocumentSheet';

/** When a bill to a Customer falls due, with the days left or past while it is still owed. */
export function billDueFigure(
  text: {
    dueDateLabel: string;
    overdueBy: (days: number) => string;
    dueToday: string;
    dueIn: (days: number) => string;
  },
  due: string,
  settlement: Pick<Settlement, 'outstanding'> | undefined,
): DocumentFact {
  return {
    label: text.dueDateLabel,
    value: formatDate(due),
    ...(settlement !== undefined &&
      isPositive(settlement.outstanding) && { note: <Countdown due={due} text={text} /> }),
  };
}

/** How long until the due date, or since it, on the User's own calendar. */
function Countdown({ due, text }: { due: string; text: Parameters<typeof billDueFigure>[0] }) {
  const days = daysBetween(today(), due);
  if (days < 0) {
    return <Typography.Text type="danger">{text.overdueBy(-days)}</Typography.Text>;
  }
  return days === 0 ? text.dueToday : text.dueIn(days);
}
