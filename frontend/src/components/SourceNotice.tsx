import { Link } from '@tanstack/react-router';
import { Alert, theme } from 'antd';
import { useState } from 'react';

import type { Destination } from '../lib/sourceDocuments';

/**
 * Above a form opened from another document: what of that document was filled in or why none of it,
 * and the way back to it.
 */
export function SourceNotice({
  to,
  linkLabel,
  filled,
  message,
}: {
  to: Destination;
  linkLabel: string;
  filled: boolean;
  message: string;
}) {
  const { token } = theme.useToken();
  // Kept as the form opened with it: choices loaded again later do not refill the form.
  const [said] = useState({ filled, message });
  return (
    <Alert
      type={said.filled ? 'info' : 'warning'}
      showIcon
      style={{ marginBottom: token.marginMD }}
      title={said.message}
      action={<Link {...to}>{linkLabel}</Link>}
    />
  );
}
