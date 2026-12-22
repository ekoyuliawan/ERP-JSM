import { Link, useNavigate } from '@tanstack/react-router';
import { Alert, Button, type ButtonProps, Card, Descriptions, Flex, Popconfirm, theme } from 'antd';
import { type KeyboardEvent, type ReactNode, type RefAttributes, useRef, useState } from 'react';

import { useMe } from '../hooks/useAuth';
import { useFocusOnMount } from '../hooks/useFocusOnMount';
import { useFocusWhenShown } from '../hooks/useFocusWhenShown';
import {
  useDeleteDocument,
  useDocumentTransition,
  useSourceDocument,
  useVoidDocument,
} from '../hooks/useSourceDocument';
import type { Currency, DocumentStatus, DocumentTrail } from '../lib/api/client';
import { NotFoundError, PermissionDeniedError, VersionConflictError } from '../lib/api/errors';
import { formatDate, formatDateTime } from '../lib/dates';
import { loadFailed } from '../lib/queryState';
import {
  type CycleActions,
  type SourceDocumentAdapter,
  cycleActions,
  cycleText,
  documentPermission,
} from '../lib/sourceDocuments';
import { ButtonLink } from './ButtonLink';
import { DocumentStatusTag } from './DocumentStatusTag';
import { Forbidden } from './Forbidden';
import { JournalEntrySection } from './JournalEntrySection';
import { LoadFailed, type Retriable } from './LoadFailed';
import { RequirePermission } from './RequirePermission';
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

interface SourceDocumentPageProps<Document extends CycleDocument> {
  document: SourceDocumentAdapter<Document>;
  id: string;
  /** The document's own header fields, as Descriptions.Item elements. */
  fields: (current: Document) => ReactNode;
  /** Its lines and totals, under the header. */
  body: (current: Document) => ReactNode;
  /** Links of its own beside the cycle actions, e.g. Cetak. */
  links?: (current: Document) => ReactNode;
}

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

  if (query.error instanceof PermissionDeniedError) {
    return <Forbidden />;
  }
  const failed = loadFailed(query);
  const notFound = query.error instanceof NotFoundError;
  const message = notFound ? text.notFound : text.loadFailed;
  // Loading again cannot bring back a document that is gone.
  const retry = notFound ? [] : [query];
  if (query.data === undefined && failed) {
    return (
      <Unavailable
        title={document.label}
        message={message}
        retry={retry}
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
      reloadFailure={failed ? { message, retry } : undefined}
    />
  );
}

interface DocumentDetailProps<
  Document extends CycleDocument,
> extends SourceDocumentPageProps<Document> {
  current: Document;
  actions: CycleActions;
  /** Why the document on screen could not be loaded again, if it could not. */
  reloadFailure: { message: string; retry: readonly Retriable[] } | undefined;
}

function DocumentDetail<Document extends CycleDocument>({
  document,
  current,
  actions,
  fields,
  body,
  links,
  reloadFailure,
}: DocumentDetailProps<Document>) {
  const { token } = theme.useToken();
  const text = cycleText(document);
  const navigate = useNavigate();
  const submit = useDocumentTransition(document, 'submit');
  const returnToDraft = useDocumentTransition(document, 'return-to-draft');
  const post = useDocumentTransition(document, 'post');
  const voidDocument = useVoidDocument(document);
  const remove = useDeleteDocument(document);
  const [voiding, setVoiding] = useState(false);
  const postButton = useRef<HTMLButtonElement>(null);
  const version = { id: current.id, version: current.version };
  const minorUnit = current.currency.minor_unit;
  const code = current.number ?? current.draft_code;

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
  const doneRef = useFocusWhenShown<HTMLDivElement>(done);

  // Starting a cycle action clears what the last one ended with, so a success message and a
  // failure never show together.
  const start = () => {
    for (const action of [...outcomes.map(({ mutation }) => mutation), remove]) {
      action.reset();
    }
  };

  // The confirmation of a Posting holds the focus while open; closed without posting, it gives
  // the focus back to the button that opened it.
  const focusPost = () => {
    postButton.current?.focus();
  };
  const focusPostOnEscape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      focusPost();
    }
  };
  // Batal takes the focus on every opening, so the keyboard reaches the confirmation and a second
  // Enter does not post.
  const cancelRef = useFocusOnMount();
  const cancelPostProps: ButtonProps & RefAttributes<HTMLButtonElement> = {
    ref: cancelRef,
    onKeyDown: focusPostOnEscape,
  };

  const onPost = async () => {
    start();
    try {
      await post.mutateAsync(version);
    } catch {
      // The alert below says why; the document stays on screen.
      focusPost();
    }
  };

  const onDelete = async () => {
    start();
    try {
      await remove.mutateAsync(version);
      await navigate(document.routes.list);
    } catch {
      // The alert below says why; the document stays on screen.
    }
  };

  return (
    <Card
      title={
        <h1 style={{ fontSize: token.fontSizeHeading4, margin: 0 }}>{text.detailTitle(code)}</h1>
      }
      extra={
        <Flex gap={token.marginSM}>
          <Link {...document.routes.list}>{text.backToList}</Link>
          {links?.(current)}
          {actions.submittable && (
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
          )}
          {actions.postable && (
            // Posting can only be undone by a Void, and its button takes the place of Ajukan, so a
            // second click on the same spot must not send it.
            <Popconfirm
              title={text.postConfirm(current.draft_code)}
              description={text.postHelp}
              okText={text.confirmPost}
              cancelText={text.cancel}
              // AntD keeps the popup open and its button busy until a returned promise settles,
              // which its `void` type does not say.
              // eslint-disable-next-line @typescript-eslint/no-misused-promises
              onConfirm={onPost}
              onCancel={focusPost}
              // Mounted anew each time it opens, so Batal is focused each time.
              destroyOnHidden
              cancelButtonProps={cancelPostProps}
              okButtonProps={{ onKeyDown: focusPostOnEscape }}
            >
              <Button ref={postButton} type="primary" loading={post.isPending}>
                {text.post}
              </Button>
            </Popconfirm>
          )}
          {actions.voidable && (
            <Button
              danger
              onClick={() => {
                start();
                setVoiding(true);
              }}
            >
              {text.void}
            </Button>
          )}
          {actions.returnable && (
            <Button
              loading={returnToDraft.isPending}
              onClick={() => {
                start();
                returnToDraft.mutate(version);
              }}
            >
              {text.returnToDraft}
            </Button>
          )}
          {actions.editable && (
            <>
              <ButtonLink {...document.routes.edit(current.id)}>{text.edit}</ButtonLink>
              <Popconfirm
                title={text.deleteConfirm(current.draft_code)}
                description={text.deleteHelp}
                okText={text.confirmDelete}
                cancelText={text.cancel}
                okButtonProps={{ danger: true, loading: remove.isPending }}
                onConfirm={() => void onDelete()}
              >
                <Button danger>{text.delete}</Button>
              </Popconfirm>
            </>
          )}
        </Flex>
      }
    >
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
      {done !== undefined && (
        <div ref={doneRef} role="status" tabIndex={-1} style={{ marginBottom: token.marginMD }}>
          <Alert type="success" showIcon role="none" title={done} />
        </div>
      )}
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
      <Descriptions column={2} style={{ marginBottom: token.marginLG }}>
        <Descriptions.Item label={text.codeLabel}>{current.draft_code}</Descriptions.Item>
        {current.number !== undefined && (
          <Descriptions.Item label={text.numberLabel}>{current.number}</Descriptions.Item>
        )}
        <Descriptions.Item label={text.statusLabel}>
          <DocumentStatusTag status={current.status} />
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
      {voiding && (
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
      )}
    </Card>
  );
}

/**
 * The Document Trail as rows of the header: who created and last changed the document, who
 * submitted, posted and voided it and when, and the void date and reason. Rows, not a
 * component, because Descriptions only lays out its own items.
 */
function trailItems(text: ReturnType<typeof cycleText>, trail: DocumentTrail) {
  const steps = [
    { label: text.createdLabel, at: trail.created_at, by: trail.created_by },
    { label: text.updatedLabel, at: trail.updated_at, by: trail.updated_by },
    { label: text.submittedLabel, at: trail.submitted_at, by: trail.submitted_by },
    { label: text.postedLabel, at: trail.posted_at, by: trail.posted_by },
    { label: text.voidedLabel, at: trail.voided_at, by: trail.voided_by },
  ];
  return (
    <>
      {steps.map(({ label, at, by }) =>
        at === undefined || by === undefined ? null : (
          <Descriptions.Item key={label} label={label}>
            {text.byAt(formatDateTime(at), by.email)}
          </Descriptions.Item>
        ),
      )}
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
