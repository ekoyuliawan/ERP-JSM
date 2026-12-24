import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, Button, Card, Descriptions, Flex, theme } from 'antd';
import { type ReactNode, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import { useLoadFailure } from '../hooks/useLoadFailure';
import { usePageSubject } from '../hooks/usePageSubject';
import { useScrollToWhenShown } from '../hooks/useScrollToWhenShown';
import {
  useDeleteDocument,
  useDocumentTransition,
  useSourceDocument,
  useVoidDocument,
} from '../hooks/useSourceDocument';
import type { Currency, DocumentStatus, DocumentTrail } from '../lib/api/client';
import { PermissionDeniedError, VersionConflictError } from '../lib/api/errors';
import { formatDate, formatDateTime } from '../lib/dates';
import { documentFailure } from '../lib/queryState';
import { trailSteps } from '../lib/trail';
import {
  type CycleActions,
  type SourceDocumentAdapter,
  cycleActions,
  cycleText,
  documentPermission,
} from '../lib/sourceDocuments';
import { ButtonLink } from './ButtonLink';
import { ConfirmButton } from './ConfirmButton';
import { type KeyFigures, DocumentSheet } from './DocumentSheet';
import { DocumentStatusLabel } from './DocumentStatusLabel';
import { DocumentTrailSteps } from './DocumentTrailSteps';
import { Forbidden } from './Forbidden';
import { JournalEntryList, JournalEntrySection } from './JournalEntrySection';
import { LoadFailed, type Retriable } from './LoadFailed';
import { type MoreAction, MoreActions } from './MoreActions';
import { RequirePermission } from './RequirePermission';
import { SuccessMessage } from './SuccessMessage';
import { TransitionErrors } from './TransitionErrors';
import { Loading, Unavailable } from './Unavailable';
import { VoidDialog } from './VoidDialog';

/** What every Source Document carries apart from its own fields (ADR 0015). */
export interface CycleDocument {
  id: string;
  status: DocumentStatus;
  draft_code: string;
  number?: string;
  currency: Currency;
  version: number;
  trail: DocumentTrail;
}

/** A document's own actions beside the cycle's. */
export interface DocumentActions {
  /** Under Aksi lain, before the cycle's Void. */
  more: readonly MoreAction[];
  /** Buttons of its own beside the cycle's, e.g. Cetak. */
  buttons?: ReactNode;
  /** The dialogs its actions open, which stay outside the frame and its colours. */
  dialogs?: ReactNode;
}

/** What one kind of Source Document puts on the arranged detail page (DocumentSheet). */
export interface Arrangement<Document> {
  /** Who the document is with, under its number; left out when it is not with one party. */
  party?: (current: Document) => string;
  /** Beside its status, e.g. its Settlement. */
  standing?: (current: Document) => ReactNode;
  figures: (current: Document) => KeyFigures;
  /** Its header data, lines, and totals. */
  sheet: (current: Document) => ReactNode;
  /** The documents it relates to, beside the sheet. */
  related?: (current: Document) => ReactNode;
  /** Under the Document Trail, e.g. an estimate the document carries. */
  afterTrail?: (current: Document) => ReactNode;
  /** A hook, called by the page of the loaded document. */
  useActions?: (current: Document) => DocumentActions;
}

const useNoActions = (): DocumentActions => ({ more: [] });

// The arranged detail takes the place of the one in a Card, which the last documents still use
// until they move over (#273, #274).
type Layout<Document> =
  | {
      arrangement?: never;
      /** The document's own header fields, as Descriptions.Item elements. */
      fields: (current: Document) => ReactNode;
      /** Its lines and totals, under the header. */
      body: (current: Document) => ReactNode;
      /** Links of its own beside the cycle actions, e.g. Cetak. */
      links?: (current: Document) => ReactNode;
    }
  | { arrangement: Arrangement<Document>; fields?: never; body?: never; links?: never };

type SourceDocumentPageProps<Document extends CycleDocument> = {
  document: SourceDocumentAdapter<Document>;
  id: string;
} & Layout<Document>;

/**
 * The detail page of a Source Document: its header, Document Trail, Journal Entry and Jurnal
 * Pembalik, and the cycle actions its status and the User's Permissions allow.
 */
export function SourceDocumentPage<Document extends CycleDocument>(
  props: SourceDocumentPageProps<Document>,
) {
  return (
    <RequirePermission permission={documentPermission(props.document, 'read')}>
      <SourceDocumentContent {...props} />
    </RequirePermission>
  );
}

function SourceDocumentContent<Document extends CycleDocument>(
  props: SourceDocumentPageProps<Document>,
) {
  const { document, id } = props;
  const text = cycleText(document);
  const query = useSourceDocument(document, id);
  const me = useMe();
  const error = useLoadFailure(query);

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const failure = error === null ? undefined : documentFailure(error, query, text);
  if (query.data === undefined && failure !== undefined) {
    return (
      <Unavailable
        title={document.label}
        {...failure}
        back={{ to: document.routes.list.to }}
        backLabel={text.backToList}
      />
    );
  }
  if (query.data === undefined || me.data === undefined) {
    return <Loading title={document.label} />;
  }
  return (
    <DocumentDetail
      // Another document starts afresh: what the last action on this one said stays behind.
      key={query.data.id}
      {...props}
      current={query.data}
      actions={cycleActions(document, query.data.status, me.data)}
      reloadFailure={failure}
    />
  );
}

type DocumentDetailProps<Document extends CycleDocument> = SourceDocumentPageProps<Document> & {
  current: Document;
  actions: CycleActions;
  /** Why the document on screen could not be loaded again, if it could not. */
  reloadFailure: { message: string; retry: readonly Retriable[] } | undefined;
};

function DocumentDetail<Document extends CycleDocument>(props: DocumentDetailProps<Document>) {
  const { document, current, actions, reloadFailure } = props;
  const { token } = theme.useToken();
  const text = cycleText(document);
  const navigate = useNavigate();
  const submit = useDocumentTransition(document, 'submit');
  const returnToDraft = useDocumentTransition(document, 'return-to-draft');
  const post = useDocumentTransition(document, 'post');
  const voidDocument = useVoidDocument(document);
  const remove = useDeleteDocument(document);
  const [voiding, setVoiding] = useState(false);
  const version = { id: current.id, version: current.version };
  const minorUnit = current.currency.minor_unit;
  const code = current.number ?? current.draft_code;
  usePageSubject(text.detailTitle(code));

  // What each status change says once it is through, and why it was refused or failed.
  const transitions = [
    {
      mutation: submit,
      done: text.submitted,
      rejected: text.submitRejected,
      failed: text.submitFailed,
    },
    {
      mutation: post,
      done: text.posted(code),
      rejected: text.postRejected,
      failed: text.postFailed,
    },
    {
      mutation: returnToDraft,
      done: text.returned,
      rejected: text.returnRejected,
      failed: text.returnFailed,
    },
  ];
  const outcomes = [...transitions, { mutation: voidDocument, done: text.voided }];
  // The dialog of a Void is still open when its request succeeds, and holds the focus until then.
  const done = voiding ? undefined : outcomes.find(({ mutation }) => mutation.isSuccess)?.done;

  // Starting a cycle action clears what the last one ended with, so a success message and a
  // failure never show together.
  const start = () => {
    for (const action of [...outcomes.map(({ mutation }) => mutation), remove]) {
      action.reset();
    }
  };

  const onPost = async () => {
    start();
    await post.mutateAsync(version);
  };

  const onDelete = async () => {
    start();
    await remove.mutateAsync(version);
    // Not awaited: the confirmation gives the focus back to the button first, and the page
    // then keeps it as the document leaves.
    void navigate(document.routes.list);
  };

  const startVoid = () => {
    start();
    setVoiding(true);
  };
  const submitButton = actions.submittable && (
    <Button
      type="primary"
      loading={submit.isPending}
      onClick={() => {
        start();
        submit.mutate(version);
      }}
    >
      {text.submit}
    </Button>
  );
  const postButton = actions.postable && (
    // Posting can only be undone by a Void, and its button takes the place of Ajukan, so a
    // second click on the same spot must not send it.
    <ConfirmButton
      title={text.postConfirm(current.draft_code)}
      description={text.postHelp}
      confirmLabel={text.confirmPost}
      cancelLabel={text.cancel}
      onConfirm={onPost}
      type="primary"
    >
      {text.post}
    </ConfirmButton>
  );
  const returnButton = actions.returnable && (
    <Button
      loading={returnToDraft.isPending}
      onClick={() => {
        start();
        returnToDraft.mutate(version);
      }}
    >
      {text.returnToDraft}
    </Button>
  );
  const editButtons = actions.editable && (
    <>
      <ButtonLink {...document.routes.edit(current.id)}>{text.edit}</ButtonLink>
      <ConfirmButton
        title={text.deleteConfirm(current.draft_code)}
        description={text.deleteHelp}
        confirmLabel={text.confirmDelete}
        cancelLabel={text.cancel}
        onConfirm={onDelete}
        danger
      >
        {text.delete}
      </ConfirmButton>
    </>
  );

  // The head of an arranged page stays on screen however far down the page is, so the page scrolls
  // to why an action failed.
  const refusal =
    remove.error ?? transitions.find(({ mutation }) => mutation.error !== null)?.mutation.error;

  const notices = (
    <Notices failure={refusal ?? undefined}>
      {reloadFailure !== undefined && (
        <LoadFailed {...reloadFailure} style={{ marginBottom: token.marginMD }} />
      )}
      {remove.error !== null && (
        <Alert
          type={remove.error instanceof VersionConflictError ? 'warning' : 'error'}
          showIcon
          style={{ marginBottom: token.marginMD }}
          title={remove.error instanceof VersionConflictError ? text.conflict : text.deleteFailed}
        />
      )}
      {done !== undefined && <SuccessMessage message={done} />}
      {transitions.map(({ mutation, rejected, failed }) => (
        <TransitionErrors
          key={rejected}
          error={mutation.error}
          rejectedMessage={rejected}
          failedMessage={failed}
          conflictMessage={text.conflict}
          lineError={text.lineError}
        />
      ))}
    </Notices>
  );
  const voidDialog = voiding && (
    <VoidDialog
      title={text.voidTitle(code)}
      help={text.voidHelp}
      confirmLabel={text.confirmVoid}
      conflictMessage={text.conflict}
      failedMessage={text.voidFailed}
      onVoid={(values) => voidDocument.mutateAsync({ ...version, ...values })}
      pending={voidDocument.isPending}
      error={voidDocument.error}
      onClose={() => {
        setVoiding(false);
      }}
    />
  );

  if (props.arrangement !== undefined) {
    return (
      <>
        <ArrangedDetail
          arrangement={props.arrangement}
          text={text}
          current={current}
          title={text.detailTitle(code)}
          notices={notices}
          voidAction={
            actions.voidable
              ? { key: 'void', label: text.void, danger: true, onSelect: startVoid }
              : undefined
          }
          cycleButtons={
            <>
              {editButtons}
              {returnButton}
            </>
          }
          primary={
            <>
              {submitButton}
              {postButton}
            </>
          }
        />
        {voidDialog}
      </>
    );
  }
  const { fields, body, links } = props;
  return (
    <Card
      title={
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.detailTitle(code)}</h1>
      }
      extra={
        <Flex gap={token.marginSM}>
          <Link {...document.routes.list}>{text.backToList}</Link>
          {links?.(current)}
          {submitButton}
          {postButton}
          {actions.voidable && (
            <Button danger onClick={startVoid}>
              {text.void}
            </Button>
          )}
          {returnButton}
          {editButtons}
        </Flex>
      }
    >
      {notices}
      <Descriptions column={2} style={{ marginBottom: token.marginLG }}>
        <Descriptions.Item label={text.codeLabel}>{current.draft_code}</Descriptions.Item>
        {current.number !== undefined && (
          <Descriptions.Item label={text.numberLabel}>{current.number}</Descriptions.Item>
        )}
        <Descriptions.Item label={text.statusLabel}>
          <DocumentStatusLabel status={current.status} />
        </Descriptions.Item>
        {fields(current)}
        {trailItems(text, current.trail)}
      </Descriptions>
      {body(current)}
      {current.trail.journal_entry !== undefined && (
        <JournalEntrySection
          id="journal-entry-title"
          title={text.journalEntryTitle}
          help={text.journalEntryHelp}
          entry={current.trail.journal_entry}
          minorUnit={minorUnit}
        />
      )}
      {current.trail.reversal_journal_entry !== undefined && (
        <JournalEntrySection
          id="reversal-entry-title"
          title={text.reversalTitle}
          help={text.reversalHelp(formatDate(current.trail.reversal_journal_entry.entry_date))}
          entry={current.trail.reversal_journal_entry}
          minorUnit={minorUnit}
        />
      )}
      {voidDialog}
    </Card>
  );
}

interface ArrangedDetailProps<Document extends CycleDocument> {
  arrangement: Arrangement<Document>;
  text: ReturnType<typeof cycleText>;
  current: Document;
  title: string;
  notices: ReactNode;
  /** Void, which stands under Aksi lain. */
  voidAction: MoreAction | undefined;
  /** The cycle's other buttons, before the document's own. */
  cycleButtons: ReactNode;
  /** The next step of the cycle, at the end. */
  primary: ReactNode;
}

/** The detail page arranged as DocumentSheet, its cycle working as in the Card one. */
function ArrangedDetail<Document extends CycleDocument>({
  arrangement,
  text,
  current,
  title,
  notices,
  voidAction,
  cycleButtons,
  primary,
}: ArrangedDetailProps<Document>) {
  const useActions = arrangement.useActions ?? useNoActions;
  const { more, buttons, dialogs } = useActions(current);
  const { journal_entry: entry, reversal_journal_entry: reversal } = current.trail;
  const minorUnit = current.currency.minor_unit;
  return (
    <>
      <DocumentSheet
        title={title}
        standing={
          <>
            <DocumentStatusLabel status={current.status} />
            {arrangement.standing?.(current)}
          </>
        }
        party={arrangement.party?.(current)}
        figures={arrangement.figures(current)}
        actions={
          <>
            <MoreActions
              label={text.moreActions}
              actions={voidAction === undefined ? more : [...more, voidAction]}
            />
            {cycleButtons}
            {buttons}
            {primary}
          </>
        }
        notices={notices}
        aside={
          <>
            {arrangement.related?.(current)}
            <DocumentTrailSteps text={text} trail={current.trail} />
            {arrangement.afterTrail?.(current)}
            {entry !== undefined && (
              <JournalEntryList
                title={text.journalEntryTitle}
                help={text.journalEntryHelp}
                entry={entry}
                minorUnit={minorUnit}
              />
            )}
            {reversal !== undefined && (
              <JournalEntryList
                title={text.reversalTitle}
                help={text.reversalHelp(formatDate(reversal.entry_date))}
                entry={reversal}
                minorUnit={minorUnit}
              />
            )}
          </>
        }
      >
        {arrangement.sheet(current)}
      </DocumentSheet>
      {dialogs}
    </>
  );
}

/**
 * The Document Trail as rows of the header: who created and last changed the document, who
 * submitted, posted and voided it and when, and the void date and reason. Rows, not a
 * component, because Descriptions only lays out its own items.
 */
function trailItems(text: ReturnType<typeof cycleText>, trail: DocumentTrail) {
  return (
    <>
      {trailSteps(text, trail).map(({ label, at, by }) => (
        <Descriptions.Item key={label} label={label}>
          {text.byAt(formatDateTime(at), by.email)}
        </Descriptions.Item>
      ))}
      {trail.void_date !== undefined && (
        <Descriptions.Item label={text.voidDateLabel}>
          {formatDate(trail.void_date)}
        </Descriptions.Item>
      )}
      {trail.void_reason !== undefined && (
        <Descriptions.Item label={text.voidReasonShownLabel}>{trail.void_reason}</Descriptions.Item>
      )}
    </>
  );
}

/** What became of an action, above the document. A new `failure` is scrolled into view. */
function Notices({ failure, children }: { failure: Error | undefined; children: React.ReactNode }) {
  const ref = useScrollToWhenShown<HTMLDivElement>(failure);
  return <div ref={ref}>{children}</div>;
}
