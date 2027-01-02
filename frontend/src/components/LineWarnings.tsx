import { Flex, theme } from 'antd';

import { SettledWarning } from './SettledWarning';

/**
 * The warnings under a line, beside each other. Each is given also while it has nothing to say (a
 * null message), so it is read out when it comes: see SettledWarning. Their order stays.
 * `refusal` stands before them in red: what Ajukan refuses of this line.
 */
export function LineWarnings({
  warnings,
  refusal,
}: {
  warnings: readonly (string | null)[];
  refusal?: string | null;
}) {
  const { token } = theme.useToken();
  return (
    <Flex wrap style={{ columnGap: token.marginMD, rowGap: token.marginXXS }}>
      {refusal !== undefined && <SettledWarning type="danger" message={refusal} />}
      {warnings.map((message, position) => (
        <SettledWarning key={position} type="warning" message={message} />
      ))}
    </Flex>
  );
}
