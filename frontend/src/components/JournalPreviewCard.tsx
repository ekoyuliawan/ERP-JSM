import { Link, type LinkOptions, linkOptions } from '@tanstack/react-router';
import { Alert, Button, Flex, Spin, theme } from 'antd';

import { useMe } from '../hooks/useAuth';
import { useJournalPreview } from '../hooks/useSourceDocument';
import type { FieldError, Permission } from '../lib/api/client';
import { ServerValidationError, VersionConflictError } from '../lib/api/errors';
import type { DocumentVersion } from '../lib/api/sourceDocumentApi';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { shortMonthYear } from '../lib/months';
import { can } from '../lib/permissions';
import { lineOfField } from '../lib/serverErrors';
import { type SourceDocumentAdapter, cycleText } from '../lib/sourceDocuments';
import { JournalCard, JournalEntryCard } from './JournalEntryCard';
import styles from './JournalEntryCard.module.css';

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

/**
 * The Journal Entry Posting a Diajukan document would write, above its lines, so that it is read
 * before it is made. What the Posting would be refused for is written here instead, with the way
 * to put it right; neither that nor a failure to load holds back Posting, which the server decides.
 */
export function JournalPreviewCard({
  document,
  current,
  date,
  minorUnit,
}: {
  document: SourceDocumentAdapter<unknown>;
  current: DocumentVersion;
  /** The date the document is booked on. */
  date: string;
  minorUnit: number;
}) {
  const { token } = theme.useToken();
  const query = useJournalPreview(document, current, true);
  const dated = (on: string) => text.dated(formatDate(on), shortMonthYear(on));

  if (query.data !== undefined && !query.isError) {
    return (
      <JournalEntryCard
        title={text.title}
        help={dated(query.data.entry_date)}
        totalText={cycleText(document).journalTotalLabel}
        entry={query.data}
        minorUnit={minorUnit}
      />
    );
  }
  const retry = () => {
    void query.refetch();
  };
  return (
    <JournalCard title={text.title} help={<span className={styles.help}>{dated(date)}</span>}>
      <div style={{ padding: token.padding }}>
        {query.isFetching || query.error === null ? (
          <Flex
            justify="center"
            align="center"
            gap="small"
            role="status"
            // About the room of a short journal, so the lines below do not jump when it arrives.
            style={{ minHeight: token.controlHeight * 4 }}
          >
            <Spin size="small" />
            {text.loading}
          </Flex>
        ) : query.error instanceof ServerValidationError ? (
          <Refusals document={document} fields={query.error.fields} />
        ) : (
          <Alert
            type="warning"
            showIcon
            // Read with the document, not announced as something that just went wrong.
            role="none"
            title={
              query.error instanceof VersionConflictError
                ? cycleText(document).conflict
                : text.failed
            }
            action={<Button onClick={retry}>{messages.retry}</Button>}
          />
        )}
      </div>
    </JournalCard>
  );
}

/** Every rule the journal breaks, each with its line, and the pages that put them right. */
function Refusals({
  document,
  fields,
}: {
  document: SourceDocumentAdapter<unknown>;
  fields: readonly FieldError[];
}) {
  const { token } = theme.useToken();
  const me = useMe();
  const links = fixes.filter(
    ({ codes, permission }) =>
      me.data !== undefined &&
      can(me.data, permission) &&
      fields.some(({ code }) => code !== undefined && codes.includes(code)),
  );
  return (
    <Alert
      type="error"
      showIcon
      role="none"
      title={text.rejected}
      description={
        <>
          <ul style={{ margin: 0, paddingInlineStart: token.paddingLG }}>
            {fields.map(({ field, message }, index) => {
              const line = lineOfField(field);
              return (
                // One field may break more than one rule.
                <li key={`${String(index)}-${field}`}>
                  {line === undefined ? message : cycleText(document).lineError(line, message)}
                </li>
              );
            })}
          </ul>
          {links.length > 0 && (
            <Flex wrap gap="middle" style={{ marginTop: token.marginXS }}>
              {links.map(({ label, link }) => (
                <Link key={label} {...link}>
                  {label}
                </Link>
              ))}
            </Flex>
          )}
        </>
      }
    />
  );
}
