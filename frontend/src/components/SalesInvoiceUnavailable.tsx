import { Link } from '@tanstack/react-router';
import { Alert, Flex, theme } from 'antd';

import { messages } from '../lib/messages';

/** Why a Sales Invoice page cannot be shown, with the way back to the list. */
export function SalesInvoiceUnavailable({ message }: { message: string }) {
  const { token } = theme.useToken();
  return (
    <Flex vertical gap={token.marginMD}>
      <Alert type="error" showIcon title={message} />
      <Link to="/sales/invoices">{messages.salesInvoices.backToList}</Link>
    </Flex>
  );
}
