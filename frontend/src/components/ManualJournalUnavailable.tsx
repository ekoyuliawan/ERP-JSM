import { Link } from '@tanstack/react-router';
import { Alert, Flex, theme } from 'antd';

import { messages } from '../lib/messages';

/** Why a Manual Journal page cannot be shown, with the way back to the list. */
export function ManualJournalUnavailable({ message }: { message: string }) {
  const { token } = theme.useToken();
  return (
    <Flex vertical gap={token.marginMD}>
      <Alert type="error" showIcon title={message} />
      <Link to="/finance/manual-journals">{messages.manualJournals.backToList}</Link>
    </Flex>
  );
}
