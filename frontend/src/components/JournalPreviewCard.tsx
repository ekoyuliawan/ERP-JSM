import { Alert, Flex, Spin, theme } from 'antd';

import { useJournalPreview, useSourceDocument } from '../hooks/useSourceDocument';
import type { FieldError } from '../lib/api/client';
import type { DocumentVersion } from '../lib/api/sourceDocumentApi';
import { formatDate } from '../lib/dates';
import { messages } from '../lib/messages';
import { shortMonthYear } from '../lib/months';
import { type SourceDocumentAdapter, cycleText } from '../lib/sourceDocuments';
import { JournalCard, JournalEntryCard } from './JournalEntryCard';
import styles from './JournalEntryCard.module.css';
import { LoadFailed } from './LoadFailed';
import { RefusalFixes } from './RefusalFixes';
import { ViolationList } from './ViolationList';

const text = messages.journalPreview;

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
  note,
}: {
  document: SourceDocumentAdapter<unknown>;
  current: DocumentVersion;
  /** The date the document is booked on. */
  date: string;
  minorUnit: number;
  /** The User has a Posting button. */
  postable: boolean;
  /** What the document's kind says under the reasons of a refusal. */
  note?: (refused: readonly FieldError[]) => string | undefined;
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
        <Refusals document={document} fields={answer.refused} note={note?.(answer.refused)} />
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
  note,
}: {
  document: SourceDocumentAdapter<unknown>;
  fields: readonly FieldError[];
  note: string | undefined;
}) {
  const { token } = theme.useToken();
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
          <RefusalFixes fields={fields} />
          {note !== undefined && <div style={{ marginTop: token.marginXS }}>{note}</div>}
        </>
      }
    />
  );
}
