import { formatQuantity } from './money';

/** The wording of a Termin written short, from a document's own messages. */
export interface PaymentTermNameText {
  paymentTermNet: (days: number) => string;
  paymentTermDiscount: (percent: string, days: number, net: number) => string;
}

/** "Net 30", or with its discount for paying early "2/10 n/30". */
export function paymentTermName(
  {
    net_days,
    discount_percent,
    discount_days,
  }: {
    net_days: number;
    discount_percent?: string | undefined;
    discount_days?: number | undefined;
  },
  text: PaymentTermNameText,
): string {
  return discount_percent === undefined || discount_days === undefined
    ? text.paymentTermNet(net_days)
    : text.paymentTermDiscount(formatQuantity(discount_percent), discount_days, net_days);
}
