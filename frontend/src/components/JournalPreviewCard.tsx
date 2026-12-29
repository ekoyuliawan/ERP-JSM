import { Link, type LinkOptions, linkOptions } from '@tanstack/react-router';
import { Alert, Flex, Spin, theme } from 'antd';

import { useMe } from '../hooks/useAuth';
import { useJournalPreview, useSourceDocument } from '../hooks/useSourceDocument';
import type { FieldError, Permission } from '../lib/api/client';
import type { DocumentVersion } from '../lib/api/sourceDocumentApi';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { shortMonthYear } from '../lib/months';
import { can } from '../lib/permissions';
import { type SourceDocumentAdapter, cycleText } from '../lib/sourceDocuments';
import { JournalCard, JournalEntryCard } from './JournalEntryCard';
import styles from './JournalEntryCard.module.css';
import { LoadFailed } from './LoadFailed';
import { ViolationList } from './ViolationList';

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
  postable,
}: {
  document: SourceDocumentAdapter<unknown>;
  current: DocumentVersion;
  /** The date the document is booked on. */
  date: string;
  minorUnit: number;
  /** The User has a Posting button. */
  postable: boolean;
}) {
  const { token } = theme.useToken();
  const query = useJournalPreview(document, current);
  const reload = useSourceDocument(document, current.id, { enabled: false });
  const dated = (on: string) => text.dated(formatDate(on), shortMonthYear(on));
  const answer = query.isError ? undefined : query.data;

  if (answer !== undefined && 'journal' in answer) {
    return (
      <JournalEntryCard
        title={text.title}
        help={dated(answer.journal.entry_date)}
        totalText={cycleText(document).journalTotalLabel}
        entry={answer.journal}
        minorUnit={minorUnit}
      />
    );
  }
  const body = () => {
    if (answer !== undefined) {
      return 'refused' in answer ? (
        <Refusals document={document} fields={answer.refused} />
      ) : (
        <LoadFailed message={cycleText(document).conflict} retry={[reload, query]} />
      );
    }
    // Kept while Coba lagi is busy, when the query has put its error aside.
    if (query.errorUpdatedAt > 0) {
      return <LoadFailed message={postable ? text.failedPostable : text.failed} retry={[query]} />;
    }
    return (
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
    );
  };
  return (
    <JournalCard title={text.title} help={<span className={styles.help}>{dated(date)}</span>}>
      <div style={{ padding: token.padding }}>{body()}</div>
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
      // Read with the document, not announced as something that just went wrong.
      role="none"
      title={text.rejected}
      description={
        <>
          <ViolationList fields={fields} lineError={cycleText(document).lineError} />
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
