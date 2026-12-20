import { Flex, theme } from 'antd';

import { messages } from '../lib/messages';
import { formatAmount } from '../lib/money';

const text = messages.cashTransfers;

interface CashTransferFlowsProps {
  /** What leaves the Rekening asal, and what the Rekening tujuan receives, as exact decimals. */
  outflow: string;
  inflow: string;
  minorUnit: number;
  /** Makes the figures' ids unique on the page, e.g. "cash-transfer". */
  idPrefix: string;
}

/** What a Transfer Kas/Bank takes from its Rekening asal and gives its Rekening tujuan. */
export function CashTransferFlows({
  outflow,
  inflow,
  minorUnit,
  idPrefix,
}: CashTransferFlowsProps) {
  const { token } = theme.useToken();
  const figures = [
    { key: 'outflow', label: text.outflowLabel, amount: outflow },
    { key: 'inflow', label: text.inflowLabel, amount: inflow },
  ];
  return (
    <Flex
      justify="end"
      align="center"
      gap={token.marginLG}
      wrap
      style={{ marginBottom: token.marginMD }}
    >
      {figures.map(({ key, label, amount }) => (
        <span key={key} style={{ whiteSpace: 'nowrap' }}>
          <span id={`${idPrefix}-${key}`}>{label}</span>:{' '}
          <output aria-labelledby={`${idPrefix}-${key}`}>{formatAmount(amount, minorUnit)}</output>
        </span>
      ))}
    </Flex>
  );
}
