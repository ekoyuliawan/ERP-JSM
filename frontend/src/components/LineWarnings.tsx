import { Flex, theme } from 'antd';

import { SettledWarning } from './SettledWarning';

/**
 * The warnings under a line, beside each other. Each is given also while it has nothing to say (a
 * null message), so it is read out when it comes: see SettledWarning. Their order stays.
 */
export function LineWarnings({ warnings }: { warnings: readonly (string | null)[] }) {
  const { token } = theme.useToken();
  return (
    <Flex gap={token.marginMD} wrap>
      {warnings.map((message, position) => (
        <SettledWarning key={position} type="warning" message={message} />
      ))}
    </Flex>
  );
}
