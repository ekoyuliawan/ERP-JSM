import { Flex, theme } from 'antd';

import { formatAmount } from '../lib/money';

export interface FormTotal {
  /** Element id the amount is labelled by, so a test or a reader finds it by its label. */
  id: string;
  label: string;
  amount: string;
}

/** The totals under a lined document form, right-aligned, each amount labelled by its caption. */
export function FormTotals({
  rows,
  minorUnit,
  children,
}: {
  rows: readonly FormTotal[];
  minorUnit: number;
  children?: React.ReactNode;
}) {
  const { token } = theme.useToken();
  return (
    <Flex vertical align="end" gap={token.marginXXS} style={{ marginBottom: token.marginMD }}>
      {rows.map(({ id, label, amount }) => (
        <span key={id} style={{ whiteSpace: 'nowrap' }}>
          <span id={id}>{label}</span>:{' '}
          <output aria-labelledby={id}>{formatAmount(amount, minorUnit)}</output>
        </span>
      ))}
      {children}
    </Flex>
  );
}
