import { Typography } from 'antd';

import type { SalesInvoice, Settlement } from '../lib/api/client';
import { daysBetween, formatDate, today } from '../lib/dates';
import { isPositive } from '../lib/money';
import type { KeyFigure } from './DocumentSheet';

/** When a bill to a Customer falls due, with the days left or past while it is still owed. */
export function billDueFigure(
  text: {
    dueDateLabel: string;
    overdueBy: (days: number) => string;
    dueToday: string;
    dueIn: (days: number) => string;
  },
  due: string,
  settlement: Settlement | undefined,
): KeyFigure {
  return {
    label: text.dueDateLabel,
    value: formatDate(due),
    ...(settlement !== undefined &&
      isPositive(settlement.outstanding) && { note: <Countdown due={due} text={text} /> }),
  };
}

/** The Faktur Pajak recorded on a bill, or that one is `awaited`; nothing for any other. */
export function taxInvoiceFigure(
  text: { taxInvoiceColumn: string; taxInvoiceMissing: string },
  taxInvoice: SalesInvoice['tax_invoice'],
  awaited: boolean,
): KeyFigure | undefined {
  if (taxInvoice === undefined && !awaited) {
    return undefined;
  }
  return {
    label: text.taxInvoiceColumn,
    value: taxInvoice?.number ?? text.taxInvoiceMissing,
    ...(taxInvoice !== undefined && { note: formatDate(taxInvoice.date) }),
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
