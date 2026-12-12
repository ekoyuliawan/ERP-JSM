import { Link } from '@tanstack/react-router';

import { messages } from '../lib/messages';

/** Where to point the Account mapped to an event code, when a missing one holds a page back. */
export function AccountMappingsLink() {
  return <Link to="/finance/account-mappings">{messages.reports.accountMappingsLink}</Link>;
}
