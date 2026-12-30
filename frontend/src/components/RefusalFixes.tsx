import { Link, type LinkOptions, linkOptions } from '@tanstack/react-router';
import { Flex, theme } from 'antd';

import { useMe } from '../hooks/useAuth';
import type { FieldError, Permission } from '../lib/api/client';
import { messages } from '../lib/messages';
import { can } from '../lib/permissions';

const text = messages.journalPreview;

/** Where each refusal is put right, for a User who may open it. */
const fixes: readonly {
  codes: readonly NonNullable<FieldError['code']>[];
  label: string;
  permission: Permission;
  link: LinkOptions;
}[] = [
  {
    codes: ['ACCOUNT_MAPPING_MISSING', 'CONTROL_ACCOUNT'],
    label: text.fixes.accountMappings,
    permission: 'account_mapping.read',
    link: linkOptions({ to: '/finance/account-mappings' }),
  },
  {
    codes: ['FISCAL_PERIOD_CLOSED'],
    label: text.fixes.fiscalYears,
    permission: 'fiscal_period.read',
    link: linkOptions({ to: '/finance/fiscal-years' }),
  },
  {
    codes: ['ACCOUNT_NOT_POSTABLE'],
    label: text.fixes.accounts,
    permission: 'account.read',
    link: linkOptions({ to: '/finance/accounts' }),
  },
];

/** The pages that put right what the Posting Engine refuses, each once. */
export function RefusalFixes({ fields }: { fields: readonly FieldError[] }) {
  const { token } = theme.useToken();
  const me = useMe();
  const links = fixes.filter(
    ({ codes, permission }) =>
      me.data !== undefined &&
      can(me.data, permission) &&
      fields.some(({ code }) => code !== undefined && codes.includes(code)),
  );
  return (
    links.length > 0 && (
      <Flex wrap gap="middle" style={{ marginTop: token.marginXS }}>
        {links.map(({ label, link }) => (
          <Link key={label} {...link}>
            {label}
          </Link>
        ))}
      </Flex>
    )
  );
}
